import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const file=new URL('../../worker.js',import.meta.url),source=await fs.readFile(file,'utf8');const code=source.replace(/^(\s*import\s+[^\n]+?\s+from\s+)(['"])(\.\/[^'"\n]+)\2/gm,(_,a,q,b)=>a+JSON.stringify(new URL(b,file).href));const central=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;
class DB{rows=new Map();fail=false;prepare(sql){const db=this;return{bind(...args){this.args=args;return this},async run(){if(db.fail)throw Error('fixture unavailable');assert.match(sql,/id LIKE 'toolv2:%'/);let n=0;for(const [k,v]of db.rows)if(k.startsWith('toolv2:')&&v.expires_at<=this.args[0]&&n++<100)db.rows.delete(k);return{success:true}},async first(){if(db.fail)throw Error('fixture unavailable');const a=this.args;if(sql.startsWith('SELECT hits')){const r=db.rows.get(a[0]);return r?{hits:r.hits}:null;}if(sql.startsWith('UPDATE')){const r=db.rows.get(a[1]);if(!r||r.hits!==a[2]||r.expires_at<=a[3])return null;r.hits=a[0];return{id:a[1]};}const r=db.rows.get(a[0]);if(sql.includes('VALUES (?,1,?)')){if(r){if(r.hits>=(sql.includes('hits<60')?60:5))return null;r.hits++;}else db.rows.set(a[0],{hits:1,expires_at:a[1]});}else{if(r)return null;db.rows.set(a[0],{hits:0,expires_at:a[1]});}return{id:a[0]};}}}}


const O='https://todoroki-gold.com',sourceUA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',destUA='Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const env={AUTH_SECRET:'test-local-only'.repeat(6),DB:new DB()};
const configurations={equity:{dir:process.env.SITES_EQ_DIR,host:'todoroki-equity-lab',src:'__Host-todoroki_equity_source',proof:'__Host-todoroki_equity_proof',session:'__Host-todoroki_equity_entry'},jp:{dir:process.env.SITES_JP_DIR,host:'todoroki-economy-data',src:'__Host-todoroki_jp_source',proof:'__Host-todoroki_jp_proof',session:'__Host-todoroki_jp_entry'},us:{dir:process.env.SITES_US_DIR,host:'todoroki-us-economy-data',src:'__Host-todoroki_us_source',proof:'__Host-todoroki_us_proof',session:'__Host-todoroki_us_entry'}};
const chromeUA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36';
const windowsSource='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36';
const windowsDest=windowsSource.replace('154.','155.');
const originalFetch=globalThis.fetch,originalWarn=console.warn;const logs=[];console.warn=x=>logs.push(x);
globalThis.fetch=async(u,init)=>{assert.equal(u,O+'/api/tools/verify','No real network allowed');return central.fetch(new Request(u,init),env);};
const sourceCall=(url,cookie,method='GET')=>central.fetch(new Request(url,{method,headers:{'User-Agent':sourceUA,Referer:O+'/','CF-Connecting-IP':'192.0.2.1',...(cookie?{Cookie:cookie}:{})}}),env);
const pair=r=>r.headers.get('Set-Cookie').split(';')[0];
try{
for(const [slug,cfg]of Object.entries(configurations)){
 if(!cfg.dir)throw Error('Missing local Sites candidate for '+slug);
 const site=(await import(pathToFileURL(cfg.dir+'/dist/server/index.js'))).default,S='https://'+cfg.host+'.easysquid66.chatgpt.site';
 const dest=(url,cookie,ua=destUA,method='GET')=>site.fetch(new Request(url,{method,headers:{'User-Agent':ua,...(cookie?{Cookie:cookie}:{})}}),{});
 let r=await sourceCall(O+'/api/tools/'+slug+'?lang=en');assert.equal(r.status,303);const sourceCookie=pair(r),prepareURL=r.headers.get('Location');
 assert.equal((await dest(prepareURL,null,destUA,'HEAD')).status,405);
 assert.equal((await dest(S+'/enter?t='+new URL(prepareURL).searchParams.get('t'))).status,403);
 r=await dest(prepareURL);assert.equal(r.status,303);const proofCookie=pair(r),finishURL=r.headers.get('Location');assert.equal(new URL(finishURL).pathname,'/api/tools/'+slug+'-finish');
 assert.equal((await dest(prepareURL)).status,403);
 const isolated=await sourceCall(finishURL);assert.equal(isolated.status,403,'PWA/Safari isolated source jar must fail safely');assert.equal(isolated.headers.get('Location'),null);
 assert.equal((await sourceCall(finishURL,cfg.src+'='+'a'.repeat(64))).status,403);
 r=await sourceCall(finishURL,sourceCookie);assert.equal(r.status,303);const entryURL=r.headers.get('Location');assert.equal(new URL(entryURL).origin,S);
 assert.equal((await sourceCall(finishURL,sourceCookie)).status,403);
 assert.equal((await dest(entryURL)).status,403);
 assert.equal((await dest(entryURL,cfg.proof+'='+'a'.repeat(64))).status,403);
 assert.equal((await dest(entryURL,proofCookie,sourceUA)).status,403);
 r=await dest(entryURL,proofCookie);assert.equal(r.status,303);assert.equal(r.headers.get('Location'),'/?lang=en');const sessionCookie=pair(r);assert.ok(sessionCookie.startsWith(cfg.session+'='));
 assert.equal((await dest(entryURL,proofCookie)).status,403);
 r=await dest(S+'/',sessionCookie);assert.equal(r.status,200);assert.match(await r.text(),/TODOROKI/);
 assert.equal((await dest(S+'/',sessionCookie,sourceUA)).status,303);assert.equal((await dest(S+'/')).status,303);
 r=await central.fetch(new Request(O+'/api/tools/'+slug,{headers:{Referer:O+'/','User-Agent':chromeUA}}),env);assert.equal(r.status,303);r=await dest(r.headers.get('Location'),null,chromeUA);assert.equal(r.status,303);assert.equal((await dest(S+'/',pair(r),chromeUA)).status,200);
 // The same production candidate also serves desktop Safari when both sides see the same UA.
 r=await sourceCall(O+'/api/tools/'+slug);assert.equal(new URL(r.headers.get('Location')).pathname,'/prepare');
 const desktopSource=pair(r);
 r=await dest(r.headers.get('Location'),null,sourceUA);assert.equal(r.status,303);const desktopProof=pair(r);
 r=await sourceCall(r.headers.get('Location'),desktopSource);assert.equal(r.status,303);
 r=await dest(r.headers.get('Location'),desktopProof,sourceUA);assert.equal(r.status,303);
 assert.equal((await dest(S+'/',pair(r),sourceUA)).status,200);
 if(slug==='equity'){
  const win=(suffix,cookie)=>central.fetch(new Request(O+'/api/tools/equity'+suffix,{headers:{Referer:O+'/','User-Agent':windowsSource,'CF-Connecting-IP':'192.0.2.2',...(cookie?{Cookie:cookie}:{})}}),env);
  const old=await win('?flow=legacy');
  assert.equal(new URL(old.headers.get('Location')).pathname,'/enter');
  assert.equal((await dest(old.headers.get('Location'),null,windowsDest)).status,403);
  r=await win('');assert.equal(new URL(r.headers.get('Location')).pathname,'/prepare');
  const winSource=pair(r);
  r=await dest(r.headers.get('Location'),null,windowsDest);assert.equal(r.status,303);const winProof=pair(r);
  const finishSuffix=new URL(r.headers.get('Location')).pathname.slice('/api/tools/equity'.length)+new URL(r.headers.get('Location')).search;
  r=await win(finishSuffix,winSource);assert.equal(r.status,303);
  r=await dest(r.headers.get('Location'),winProof,windowsDest);assert.equal(r.status,303);
  assert.equal((await dest(S+'/',pair(r),windowsDest)).status,200);
  console.log('Windows equity: legacy different UA denied; default proof with different UA passed.');
 }
 for(const entry of logs){const text=JSON.stringify(entry);assert.ok(!text.includes(sourceUA)&&!text.includes(destUA)&&!text.includes(sourceCookie)&&!text.includes(proofCookie));}
 console.log(slug+': exact central/Sites local v2 and unchanged v1 integration passed; different-UA and same-UA desktop Safari success, isolated-jar denial, proof/replay/unauthenticated protections.');
}
}finally{globalThis.fetch=originalFetch;console.warn=originalWarn;}
