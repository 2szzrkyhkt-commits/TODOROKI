import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {safePublicLink,mergePublicLinks,publicLinks,persistCombinedStatus,readPublicLinks} from './public-feed.mjs';
const at='2026-11-19T12:00:00.000Z',old='2026-11-18T12:00:00.000Z';
const url=i=>`https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/${1000+i}.htm`;
const link=(i,date=old)=>({title:'Mock title',official_url:url(i),checked_at:date});
const row=i=>({title:'Mock title',url:url(i),source_family:'taxanswer',readback:true});
const report=(rows=[row(2)])=>({at,verified:rows});
test('newest dedupe fixed fields',()=>{const x=mergePublicLinks([link(1),link(2)],report([{...row(2),raw_key:'mock',token:'mock'}]));assert.deepEqual(x,[link(2,at),link(1)]);assert.deepEqual(Object.keys(x[0]),['title','official_url','checked_at']);});
test('deterministic ordering and cap30',()=>{const rows=Array.from({length:50},(_,i)=>row(i));const a=mergePublicLinks([],report(rows));assert.equal(a.length,30);assert.deepEqual(a,mergePublicLinks([],report(rows.reverse())));});
test('unverified/malformed entire batch preserves prior',()=>{for(const r of [null,{},report([{...row(1),readback:false}]),report([row(2),{...row(3),source_family:'mof'}]),report(Array(101).fill(row(2))),report([{...row(1),title:'<bad>'}]),{at:'bad',verified:[row(1)]}])assert.deepEqual(mergePublicLinks([link(1)],r),[link(1)]);});
test('empty or failed batch preserves prior',()=>{assert.deepEqual(mergePublicLinks([link(1)],report([])),[link(1)]);assert.deepEqual(mergePublicLinks([link(1)],{state:'failed'}),[link(1)]);});
test('bad private prior never escapes',()=>assert.deepEqual(publicLinks([{...link(1),private:'mock'}, {...link(2),official_url:'https://evil.invalid/1.htm'}]),[link(1)]));
test('strict source URL boundary',()=>{for(const u of [url(1)+'?x=1',url(1)+'#x',url(1).replace('https','http'),url(1).replace('www.nta.go.jp','www.nta.go.jp.evil.invalid'),url(1).replace('shotoku','../shotoku'),url(1).replace('1001.htm','index.htm'),url(1).replace('shotoku','%73hotoku'),'https://www.nta.go.jp/law/tsutatsu//1.htm'])assert.equal(safePublicLink({...link(1),official_url:u}),null);});
test('circular allowed but family mismatch rejected',()=>{const r={...row(1),source_family:'tsutatsu',url:'https://www.nta.go.jp/law/tsutatsu/kihon/shotoku/01/05.htm'};assert.equal(mergePublicLinks([],report([r])).length,1);assert.deepEqual(mergePublicLinks([],report([{...r,source_family:'taxanswer'}])),[]);});
test('invalid time/title rejected',()=>{for(const x of [{checked_at:'2026-02-30T12:00:00Z'},{title:'a'.repeat(301)},{title:'\u0000'}, {checked_at:'2026-11-19'}])assert.equal(safePublicLink({...link(1),...x}),null);});
function memory(previous){const reads=[],writes=[];return {reads,writes,env:{TAX:{async get(k,type){reads.push([k,type]);return type==='json'?previous:JSON.stringify(previous);},async put(k,v){writes.push([k,JSON.parse(v)]);}}}};}
test('idle reuses single read and status write, preserves original fields',async()=>{const m=memory({phase:'collect',total_saved:446,history:{old:true},nta_public_links:[link(1)]});const r={phase:'idle',history:{current:true},nta:report()};await persistCombinedStatus(m.env,r);assert.deepEqual(m.reads,[['status','json']]);assert.equal(m.writes.length,1);assert.equal(m.writes[0][0],'status');assert.equal(m.writes[0][1].total_saved,446);assert.deepEqual(m.writes[0][1].history,{old:true});assert.deepEqual(m.writes[0][1].nta,r.nta);});
test('non-idle adds one read only, preserves new eGov and NTA status',async()=>{const m=memory({total_saved:445,nta_public_links:[link(1)]});const r={phase:'collect',total_saved:446,egov:{state:'blocked'},history:{x:1},nta:report()};await persistCombinedStatus(m.env,r);assert.equal(m.reads.length,1);assert.equal(m.writes.length,1);assert.equal(m.writes[0][1].total_saved,446);assert.deepEqual(m.writes[0][1].egov,r.egov);assert.deepEqual(m.writes[0][1].nta,r.nta);assert.equal(m.writes[0][1].nta_public_links.length,2);});
test('failed status read never destroys prior',async()=>{let writes=0;await assert.rejects(persistCombinedStatus({TAX:{get:async()=>{throw Error('mock');},put:async()=>writes++}},{phase:'idle'}));assert.equal(writes,0);});
test('RPC reader fixed key strips all other fields no writes',async()=>{const m=memory({nta_public_links:[{...link(1),secret:'mock'}],nta:{private:'mock'}});assert.deepEqual(await readPublicLinks(m.env),[link(1)]);assert.deepEqual(m.reads,[['status',undefined]]);assert.equal(m.writes.length,0);});
test('RPC reader malformed/missing/oversized safe empty',async()=>{for(const raw of [null,'bad','x'.repeat(256*1024+1),JSON.stringify({nta_public_links:Array(31).fill(link(1))})])assert.deepEqual(await readPublicLinks({TAX:{get:async()=>raw}}),[]);assert.deepEqual(await readPublicLinks({TAX:{get:async()=>{throw Error('mock');}}}),[]);});
test('named wrapper exposes only the fixed catalog read', async () => {
  const source = readFileSync(new URL('./entrypoint.mjs', import.meta.url), 'utf8')
    .replace("import {WorkerEntrypoint,DurableObject} from 'cloudflare:workers';", 'class WorkerEntrypoint { constructor(env) { this.env = env; } } class DurableObject {}')
    .replace("import taxWorker,{tick} from './worker.mjs';", 'const taxWorker = {existing: true}; const tick=()=>{};')
    .replace("'./nta.mjs'", JSON.stringify(new URL('./nta.mjs', import.meta.url).href))
    .replace("'./coordinator.mjs'", JSON.stringify(new URL('./coordinator.mjs', import.meta.url).href))
    .replace("'./public-catalog.mjs'", JSON.stringify(new URL('./public-catalog.mjs', import.meta.url).href));
  const module = await import('data:text/javascript,' + encodeURIComponent(source));
  const m = memory({rows: []});
  const rpc = new module.TaxPublicFeed(m.env);
  assert.deepEqual(Object.getOwnPropertyNames(module.TaxPublicFeed.prototype), ['constructor', 'catalog']);
  assert.deepEqual(await rpc.catalog(), {rows: []});
  await assert.rejects(rpc.catalog('status'));
  assert.deepEqual(m.reads, [['public-tax-catalog', 'json']]);
  assert.deepEqual(module.default, {existing: true});
});
