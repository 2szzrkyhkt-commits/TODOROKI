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
  const serveLocal=route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base)return route.abort();
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:{optionalAllowed:false}});
    let file=path.join(root,url.pathname);
    if(file.endsWith('/'))file+='index.html';
    if(!path.extname(file))file+='.html';
    if(!file.startsWith(root)||!fs.existsSync(file))return route.fulfill({status:404});
    return route.fulfill({path:file,contentType:file.endsWith('.mjs')?'application/javascript':undefined});
  };
  await ctx.route('**/*',serveLocal);
// Exercise the generated article pages in the existing offline Chromium context.
{
  const issues=[];
  let total=0, tables=0;
  const cases=[['toyo-tire-5105-2026-q3',14,22],['odawara-engineering-6149-2026-q3',8,27]];
  // Headless Chromium normally hides the vertical scrollbar. Reproduce the
  // desktop gutter separately, without changing the mobile test environment.
  const desktop=await chromium.launch({ignoreDefaultArgs:['--hide-scrollbars']});
  try {
    const pc=await desktop.newContext({serviceWorkers:'block'});
    await pc.route('**/*',serveLocal);
    const page=await pc.newPage();
    const gutters=new Set();
    let checked=0;
    for (const lang of ['en','es','pt','zh-Hans','zh-Hant']) {
      for (const [slug] of cases) {
        await page.goto(base+prefix(lang)+'/'+slug);
        await page.addStyleTag({content:'html { overflow-y:scroll } html::-webkit-scrollbar {width:15px}'});
        for (const width of [1280,1363,1440]) {
          await page.setViewportSize({width,height:800});
          const metrics=await page.evaluate(async()=>{
            await document.fonts.ready;
            const root=document.documentElement;
            const header=document.querySelector('[data-localized-header]');
            const rect=header.getBoundingClientRect();
            const w=root.clientWidth;
            const picker=header.querySelector('select[data-todoroki-language]').getBoundingClientRect();
            return {left:rect.left,right:rect.right,w,gutter:innerWidth-w,
              excess:root.scrollWidth-w,picker:picker.width>0 && picker.left>=0 && picker.right<=w};
          });
          const {left,right,w,gutter,excess,picker}=metrics;
          assert.ok(gutter>0 && Math.abs(left)<=1 && Math.abs(right-w)<=1 && excess===0 && picker,
            lang+' '+slug+' '+width+' '+JSON.stringify(metrics));
          gutters.add(gutter);
          checked++;
        }
      }
    }
    console.log('Localized desktop header: '+checked+' views passed, gutter px: '+[...gutters].join(','));
  } finally {
    await desktop.close();
  }
  for (const width of [320,375,390,430,1280]) {
    const view=await ctx.newPage();
    view.on('pageerror',e=>issues.push(e.message));
    await view.setViewportSize({width,height:844});
    for(const [slug,n,p] of cases){
      await view.goto(base+'/'+slug);
      for(const [i,lang] of langs.entries()){
        const expected=base+prefix(lang)+'/'+slug;
        await view.waitForURL(expected,{timeout:10000});
        await view.waitForLoadState('load');
        const result=await view.evaluate(async()=>{
          await document.fonts.ready;
          const article=document.querySelector('main article');
          const h=article.querySelector('h1');
          const rect=h.getBoundingClientRect();
          const seen=[];
          article.querySelectorAll('details').forEach(el=>el.open=true);
          for(const t of article.querySelectorAll('table')){
            let el=t.parentElement;
            while(el!==article && !/(auto|scroll)/.test(getComputedStyle(el).overflowX))el=el.parentElement;
            const w=el.clientWidth;
            const dx=el.scrollWidth-w;
            el.scrollLeft=dx;
            if(!t.offsetWidth || !w || (dx>1 && Math.abs(el.scrollLeft-dx)>2))seen.push('table scroll');
            el.scrollLeft=0;
          }
          const text=article.innerText;
          const comma=['es','pt'].includes(document.documentElement.lang);
          const pe=location.pathname.includes('5105')?'8.76':'15.24';
          const price=location.pathname.includes('5105')?'4,195':'2,290';
          if(!text.includes(comma?price.replace(',','.'):price)||!text.includes(comma?pe.replace('.',','):pe))seen.push('price or P/E');
          return {errors:seen,count:article.querySelectorAll('table').length,
            paragraphs:article.querySelectorAll(':scope > p').length,
            locale:document.documentElement.lang,canonical:document.querySelector('link[rel=canonical]').href,
            heading:rect.width>0 && rect.left>=-1 && rect.right<=innerWidth+1 && h.scrollWidth<=h.clientWidth+1,
            excess:document.documentElement.scrollWidth-document.documentElement.clientWidth,
            draft:/DRAFT|非公開原稿/.test(article.innerText)||!!document.querySelector('meta[name=robots][content*=noindex]'),
            foreign:[...article.querySelectorAll('a[href]')].some(a=>a.origin!==location.origin)};
        });
        const msg=slug+' '+lang+' '+width+'px '+JSON.stringify(result);
        assert.equal(result.canonical,expected,msg);
        assert.equal(result.locale,lang,msg);
        assert.equal(result.count,n,msg);
        assert.equal(result.paragraphs,p,msg);
        assert.ok(result.heading && result.excess<=1 && !result.draft && !result.foreign && !result.errors.length,msg);
        total++;tables+=result.count;
        const picker=view.locator('select[data-todoroki-language]:visible').first();
        assert.equal(await picker.inputValue(),lang,msg);
        const next=langs[(i+1)%langs.length];
        await picker.selectOption(next);
        await view.waitForURL(base+prefix(next)+'/'+slug,{timeout:10000});
      }
    }
    await view.close();
  }
  assert.deepEqual(issues,[]);
  console.log('Q3 5105/6149: '+total+' views and switches, '+tables+' tables passed at 320/375/390/430/1280');
}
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
