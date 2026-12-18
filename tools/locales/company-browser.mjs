// Run after the normal site build, with the quality workflow's Playwright.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const langs=['ja','en','es','pt','zh-Hans','zh-Hant','ko'];
const slugs=fs.readdirSync(root).filter(f=>/^gmo-.*\.html$/.test(f)).map(f=>f.slice(0,-5));
const base='https://todoroki-gold.com';
const prefix=l=>l==='ja'?'':'/'+l;
const browser=await chromium.launch();
try{
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base)return route.abort();
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:{optionalAllowed:false}});
    let file=path.join(root,url.pathname);
    if(file.endsWith('/'))file+='index.html';
    if(!path.extname(file))file+='.html';
    if(!file.startsWith(root)||!fs.existsSync(file))return route.fulfill({status:404});
    return route.fulfill({path:file,contentType:file.endsWith('.mjs')?'application/javascript':undefined});
  });
  const errors=[];
  for(const width of [320,390,1280]){
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width,height:850});
    for(const slug of slugs){
      await page.goto(base+'/'+slug);
      for(const [i,lang] of langs.entries()){
        const url=base+prefix(lang)+'/'+slug;
        const picker=page.locator('select[data-todoroki-language]:visible').first();
        assert.equal(page.url(),url);
        assert.equal(await picker.inputValue(),lang);
        const metrics=await page.evaluate(()=>{
          const title=document.querySelector('h1'),box=title.getBoundingClientRect();
          const picker=[...document.querySelectorAll('[data-todoroki-language]')].find(n=>n.offsetWidth);
          const rect=picker.getBoundingClientRect();
          return {
            title:title.innerText,canonical:document.querySelector('link[rel=canonical]').href,
            overflow:Math.max(document.documentElement.scrollWidth-innerWidth,box.right-innerWidth,-box.left,rect.right-innerWidth,-rect.left),
            body:document.querySelector('main').innerText,related:[...document.querySelectorAll('main a[href*="/gmo-"]')].map(a=>a.textContent.trim())
          };
        });
        assert.equal(metrics.canonical,url);
        assert.match(metrics.title,/GMO/);
        assert(metrics.overflow<=1,url+' overflow at '+width+': '+metrics.overflow);
        assert(metrics.body.length>380,url);
        assert(metrics.related.every(Boolean),url);
        if(slug.includes('recovery')){
          assert.match(metrics.body.normalize('NFKC'),/25%/);
          assert(metrics.related.some(a=>a.includes('GMO')||lang==='ko'),url);
        }
        const next=langs[(i+1)%langs.length];
        await Promise.all([page.waitForURL(base+prefix(next)+'/'+slug),picker.selectOption(next)]);
      }
      console.log(width,slug,'7 editions and language switches OK');
    }
    for(const lang of langs.slice(0,-1)){
      await page.goto(base+prefix(lang)+'/compound-interest/');
      for(const [id,value] of Object.entries({initial:100000,monthly:0,rate:5,years:1})){
        await page.fill('#'+id,String(value));
      }
      await page.click('#calculate');
      const total=await page.locator('#total').innerText();
      assert.equal(total.replace(/\D/g,''),'105000',[lang,width,total].join(' '));
      const calculator=base+prefix(lang)+'/break-even/';
      await page.goto(calculator);
      const fillBreakEven=async (fixed,price,variable,target)=>{
        for(const [id,value] of Object.entries({fixed,price,variable,target})){
          await page.fill('#'+id,String(value));
        }
        assert.equal(await page.locator('#wholeProfit').innerText(),'—');
      };
      const verifyResult=async (id,value)=>{
        const shown=await page.locator('#'+id).innerText();
        assert.equal(shown.replace(/\D/g,''),value,[lang,width,id,shown].join(' '));
      };
      await fillBreakEven(300,1.2,1,0);
      await page.click('#calculate');
      await verifyResult('qty','1500');
      await fillBreakEven(1000,500,200,300);
      await page.locator('#target').press('Enter');
      assert.equal(page.url(),calculator);
      await verifyResult('goalqty','5');
      await verifyResult('goalsales','2167');
      await verifyResult('wholeSales','2500');
      await verifyResult('wholeProfit','500');
      await fillBreakEven('1000000000000','1000000000000','999999999999.999999999999','1000000000000');
      await page.click('#calculate');
      await verifyResult('goalqty','2'+'0'.repeat(24));
      const overflow=await page.evaluate(()=>Math.max(
        document.documentElement.scrollWidth-innerWidth,
        ...[...document.querySelectorAll('.metric')].map(n=>n.scrollWidth-n.clientWidth)
      ));
      assert(overflow<=1,calculator+' overflow at '+width+': '+overflow);
      await page.fill('#price','0');
      await page.click('#calculate');
      const warning=await page.locator('#error').innerText();
      assert(warning.trim() && (lang==='ja'||!/[ぁ-ヿ]/u.test(warning)),calculator+' invalid input warning');
      assert.equal(await page.locator('#wholeSales').innerText(),'—');
      await page.goto(base+prefix(lang)+'/site-map');
      const input=page.locator('#page-query');
      await input.fill('ＧＭＯ');
      for(const filter of [lang,'ko']){
        await page.selectOption('#page-language',filter);
        const hits=await page.locator('#site-map-entries a:visible').evaluateAll(links=>links.map(a=>a.pathname));
        for(const slug of slugs)assert(hits.includes(prefix(filter)+'/'+slug),[width,lang,filter,slug,hits].join(' '));
      }
    }
    await page.close();
  }
  // Reproduce a language selection before the deferred handler is available.
  const early = await ctx.newPage();
  early.on('pageerror', err => errors.push([early.url(),err.message]));
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  await early.route('**/assets/language-picker.js', async route => {
    await ready;
    await route.fallback();
  });
  await early.goto(base+'/zh-Hans/price-value',{waitUntil:'commit'});
  const control = early.locator('select[data-todoroki-language]');
  try {
    await control.focus();
    await control.selectOption('ko');
    assert.equal(await control.inputValue(),'ko');
  } finally { release(); }
  await early.waitForURL(base+'/ko/price-value',{timeout:10000});
  assert.equal(await control.inputValue(),'ko');
  await control.selectOption('ja');
  await early.waitForURL(base+'/price-value',{timeout:10000});
  assert.equal(await control.inputValue(),'ja');
  await early.close();
  assert.deepEqual(errors,[]);
  console.log('84 article views and switches, 36 directory filters and 18 checks each for compound interest and break-even passed.');
}finally{await browser.close();}
