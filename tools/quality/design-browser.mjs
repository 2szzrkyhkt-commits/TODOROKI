// Run after the regular locale build. Serve only the local build, including API fixtures.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = 'http://127.0.0.1';
const pages = ['/', '/price-value', '/ubi-ai', '/chiikawa-related-stocks',
  '/gmo-stock-recovery-data-breach', '/christmas-stock-impact-20261208'];
const langs = ['ja','en','es','pt','zh-Hans','zh-Hant','ko'];
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
const errors = [];
try {
  const context = await browser.newContext({serviceWorkers:'block', reducedMotion:'reduce'});
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({json:{
      optionalAllowed:false,member:null,items:[],results:[],rows:[]
    }});
    let file = join(root,decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) return route.abort();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file,'index.html');
    else if (!extname(file)) file += '.html';
    return existsSync(file) ? route.fulfill({path:file}) : route.fulfill({status:404});
  });
  for (const [width,height] of [[320,640],[390,844],[768,1024],[1366,900]]) {
    const page = await context.newPage();
    page.on('pageerror', err => errors.push([page.url(),err.message]));
    await page.setViewportSize({width,height});
    for (const route of pages) for (const lang of langs) {
      const url = origin+(lang==='ja'?'':'/'+lang)+route;
      const key = [url,width].join(' ');
      assert((await page.goto(url)).ok(),key);
      await page.evaluate(() => document.fonts.ready);
      const result = await page.evaluate(() => {
        const visible = s => [...document.querySelectorAll(s)].filter(el=>el.offsetWidth);
        const picker = visible('select[data-todoroki-language]')[0];
        const actions = visible('.hero-actions a');
        const blocked = actions.filter(el=>{
          const r = el.getBoundingClientRect();
          return !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }).length;
        return {
          lang:document.documentElement.lang, picker:picker?.value,
          overflow:document.documentElement.scrollWidth-innerWidth,
          blocked, count:actions.length, title:document.querySelector('h1')?.innerText,
          decorations:document.querySelectorAll('.hero video, #about video, .end-video, .ofuse-header-button img, .todoroki-support img').length,
          retiredAssets:performance.getEntriesByType('resource').filter(e =>
            /\/(bull-mobile\.mp4|todoroki-hero-clean\.mp4|market-open\.webp|site-motion\.js|todoroki-ofuse-button-3\.png)$/.test(new URL(e.name).pathname)
          ).length,
          empty:visible('.site-header .mobile-links a').some(el=>!el.textContent.trim()&&!el.ariaLabel),
          kana:/[ぁ-んァ-ヺ]/.test(visible('.revival-section').map(el=>el.innerText).join('')),
          events:document.querySelectorAll('script[src="/assets/article-events.js"]').length
        };
      });
      assert.equal(result.lang,lang,key);
      if (result.picker!==undefined) assert.equal(result.picker,lang,key);
      assert(result.overflow<=1 && !result.empty, key+JSON.stringify(result));
      if (lang==='ko') assert(!result.kana && result.events<=1,key);
      if (route.startsWith('/gmo-')) assert.match(result.title,/GMO/,key);
      assert.equal(result.retiredAssets,0,key);
      assert.equal(result.decorations,0,key);
      if (route==='/' && lang!=='ko') {
        assert.equal(result.count,2,key);
        assert.equal(result.blocked,0,key);
      }
    }
    console.log(width, pages.length*langs.length, 'localized views passed');
    await page.close();
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
