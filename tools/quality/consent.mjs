// Exercise actual privacy source on localhost. All external requests are aborted.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const source=await fs.readFile('assets/privacy-controls.js','utf8');
const server=createServer(async(req,res)=>{
 if(req.url==='/assets/privacy-controls.js'){res.setHeader('Content-Type','application/javascript');res.end(source);return;}
 if(['/behavioral-economics','/selling-at-a-loss','/accounting-postulates','/ko/price-value','/price-value'].includes(req.url)){
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await fs.readFile('.'+req.url+'.html'));return;
 }
 if(req.url==='/business-ma'){res.setHeader('Content-Type','text/html');res.end(await fs.readFile('business-ma.html'));return;}
 if(req.url.startsWith('/assets/')&&!req.url.includes('..')){
  const path=new URL(req.url,'http://localhost').pathname;
  try{const data=await fs.readFile('.'+path);res.setHeader('Content-Type',path.endsWith('.css')?'text/css':'application/javascript');res.end(data);}catch{res.statusCode=404;res.end();}return;
 }
 if(req.url==='/api/privacy/region'){res.setHeader('Content-Type','application/json');res.end('{"optionalAllowed":true}');return;}
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="ja"><head><script defer src="/assets/privacy-controls.js"></script></head><body><main>Fixture</main></body></html>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {});const evidence=[];
try{
 const context=await browser.newContext();const external=[];
 await context.route('**/*',async route=>{
  if(route.request().url().startsWith(origin))return route.continue();
  external.push(route.request().url().split('?')[0]);return route.abort();
 });
 const page=await context.newPage();await page.goto(origin+'/accounting-postulates');await page.locator('#td-privacy-open').waitFor();await page.waitForTimeout(300);
 assert.equal(external.length,0);evidence.push('default denies optional requests');
 await page.locator('#td-privacy-open').click();await page.locator('#td-ads').check();await page.locator('#td-save').click();await page.waitForLoadState();await page.waitForTimeout(300);
 assert.equal(external.filter(u=>u.includes('adsbygoogle')).length,1);evidence.push('one ad-loader request after explicit choice, external request intercepted');
 await page.locator('#td-privacy-open').click();await page.locator('#td-reject').click();await page.waitForLoadState();await page.waitForTimeout(300);
 assert.equal(await page.locator('script[src*="adsbygoogle"]').count(),0);evidence.push('reject removes loader on reload');
 for(const slug of ['behavioral-economics','selling-at-a-loss']){
  await page.goto(origin+'/'+slug);
  assert.equal(await page.locator('template[data-ad-measurement]').count(),1);
  assert.equal(external.filter(u=>u.includes('.a8.net/')).length,0);
 }
 await context.close();
 const returning=await browser.newContext();
 const attempted=[];
 await returning.route('**/*',route=>{
  const url=route.request().url();
  if(url.startsWith(origin+'/'))return route.continue();
  attempted.push(url);return route.abort();
 });
 const reader=await returning.newPage();
 await reader.goto(origin+'/price-value');
 await reader.evaluate(()=>localStorage.setItem('todoroki_privacy_v1',JSON.stringify({version:1,time:Date.now(),analytics:false,ads:true})));
 for(const slug of ['behavioral-economics','selling-at-a-loss']){
  attempted.length=0;
  await Promise.all([reader.waitForEvent('requestfailed',r=>r.url().includes('.a8.net/')),reader.goto(origin+'/'+slug)]);
  assert.equal(attempted.filter(u=>u.includes('.a8.net/')).length,1);
  assert.equal(attempted.filter(u=>u.includes('adsbygoogle')).length,0);
 }
 await reader.goto(origin+'/ko/price-value');
 assert.equal(await reader.locator('header.site-header a.logo').getAttribute('href'),'/ko/');
 assert.equal(await reader.locator('#td-ads').isDisabled(),true);
 await returning.close();
 evidence.push('two existing measurement images gated, Korean header preserved, all external requests intercepted');
 // Use a local image response. Merely checking the src attribute misses
 // lazy-loading regressions when the pending image has no layout box.
 const images=await browser.newContext({viewport:{width:390,height:844}});
 let hits=0;
 await images.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin)return route.continue();
  if(url.hostname==='srv2.trafficgate.net'){
   hits++;
   if(hits>1)return route.abort();
   return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="728" height="90"/>'});
  }
  return route.abort();
 });
 const viewer=await images.newPage();
 await viewer.goto(origin+'/price-value');
 const slot=viewer.locator('.td-banner').first();
 await slot.scrollIntoViewIfNeeded();
 const reserved=await slot.evaluate(e=>e.offsetHeight);
 assert.ok(reserved>=90);
 assert.equal(hits,0);
 await viewer.evaluate(()=>localStorage.setItem('todoroki_privacy_v1',JSON.stringify({version:1,time:Date.now(),analytics:false,ads:true})));
 for(const ok of [true,false]){
  await viewer.reload();
  await slot.scrollIntoViewIfNeeded();
  await viewer.waitForFunction(()=>{
   const img=document.querySelector('.td-banner img');
   return img?.src && img.complete && (img.naturalWidth>0 || img.style.display==='none');
  },null,{timeout:5000});
  await slot.locator('span').waitFor({state:ok?'hidden':'visible'});
  assert.equal(hits,ok?1:2);
  assert.equal(await slot.locator('img').isVisible(),ok);
  assert.equal(await slot.evaluate(e=>e.offsetHeight),reserved);
 }
 await images.close();
 evidence.push('lazy image after consent, fallback on failure, stable reserved height');
 const sensitive=await browser.newContext({storageState:{cookies:[],origins:[{origin,localStorage:[{name:'todoroki_privacy_v1',value:JSON.stringify({version:1,time:Date.now(),analytics:true,ads:true})}]}]}});
 await sensitive.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 const login=await sensitive.newPage();await login.goto(origin+'/login');await login.locator('#td-privacy-open').waitFor();await login.waitForTimeout(300);
 assert.equal(await login.locator('script[src*="adsbygoogle"]').count(),0);evidence.push('login page excludes ads even with saved consent');await sensitive.close();
 // Render the actual proposed article source, not the currently deployed article.
 await fs.mkdir('quality-results',{recursive:true});
 for(const width of [390,1440]){
  const local=await browser.newContext({viewport:{width,height:900}});const pageErrors=[];
  await local.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  const article=await local.newPage();article.on('pageerror',e=>pageErrors.push(e.message));
  await article.goto(origin+'/business-ma');await article.locator('#cash-example').waitFor();await article.waitForTimeout(300);
  assert.equal(await article.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,'article overflow at '+width);
  assert.ok((await article.locator('.comparison-scroll').innerText()).includes('119.78'));
  assert.equal(await article.locator('.comparison-scroll th[scope="row"]').count(),2);
  assert.deepEqual(pageErrors,[]);
  await article.screenshot({path:`quality-results/article-source-${width}.png`,fullPage:true});
  await local.close();
 }
 console.log('actual M&A article source: 390/1440px, calculation table, headers and no JS/viewport errors passed');
 await fs.mkdir('quality-results',{recursive:true});await fs.writeFile('quality-results/consent.json',JSON.stringify({39:{errors:[],evidence:[{scope:'isolated real-source browser contract; not production ad delivery',cases:evidence}]}},null,2));
 console.log('consent contracts passed:',evidence.length);
}finally{await browser.close();server.close();}

await import('./boki-content.mjs');

await import('./home-cards.mjs');

await import('./income-tax-browser.mjs');

await import('./tax-history-browser.mjs');

await import('./tax-course-browser.mjs');

await import('./page-search-browser.mjs');

await import('./gasoline-dates-browser.mjs');

await import('./economy-reading-browser.mjs');

await import('./contextual-links-browser.mjs');

await import('./behavior-evidence-browser.mjs');
await import('./indicator-examples-browser.mjs');

await import('./momentum-examples-browser.mjs');
await import('./donchian-examples-browser.mjs');

await import('./image-probe-browser.mjs');
