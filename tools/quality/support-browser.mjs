// Inspect real markup from the multilingual build. No support or ad requests.
import {stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd();
const origin='https://todoroki-gold.com';
const retired=/\/(?:bull-mobile\.mp4|todoroki-hero-clean\.mp4|market-open\.webp|site-motion\.js|todoroki-ofuse-button-3\.png)(?:\?|$)/i;
const homes=['/','/en/','/es/','/pt/','/zh-Hans/','/zh-Hant/','/ko/'];
const samples=['/price-value','/fundamental-analysis','/ubi-ai','/compound-interest/','/break-even/','/ko/price-value','/en/price-value','/login','/fj-next-8935-valuation-20261201'];
const devices=[[320,640],[375,812],[390,844],[430,932],[844,390],[1366,900]];
export async function inspectSupport(browser) {
  const engine=browser.browserType().name();
  const problems=[];
  let count=0;
  for (const [width,height] of devices) {
    const mobile=width<1000;
    const ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',reducedMotion:'reduce'});
    await ctx.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(retired.test(url.pathname)||url.hostname==='ofuse.me')problems.push([width,'request',url.pathname]);
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:{optionalAllowed:false,member:null,results:[],items:[]}});
      let f=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(f!==root&&!f.startsWith(root+sep))return route.abort();
      try{
        if((await stat(f).catch(()=>null))?.isDirectory())f+='/index.html';
        else if(!extname(f))f+='.html';
        await route.fulfill({path:f,contentType:f.endsWith('.mjs')?'text/javascript':undefined});
      }catch{await route.fulfill({status:404});}
    });
    try {
      const p=await ctx.newPage();
      for(const path of [...homes,...(width===390||width===320||width===1366?samples:[])]) {
        const resp=await p.goto(origin+path,{waitUntil:'load'});
        if(!resp?.ok()){problems.push([width,path,resp?.status()]);continue;}
        await p.evaluate(()=>document.fonts.ready);
        const x=await p.evaluate(()=>{
          const visible=selector=>[...document.querySelectorAll(selector)].filter(a=>a.offsetWidth&&getComputedStyle(a).visibility!=='hidden');
          const links=visible('a[href="https://ofuse.me/todoroki_gold"],a[href="/#todoroki-support"]');
          const a=links[0], box=a?.getBoundingClientRect();
          const controls=visible('header.site-header .logo, header.site-header .todoroki-language-picker, header.site-header .account-link, header.site-header .header-support, header.site-header .ofuse-header-button, header.site-header .todoroki-support a');
          const rects=controls.map(t=>t.getBoundingClientRect());
          const overlap=rects.some((r,i)=>rects.slice(i+1).some(s=>Math.min(r.right,s.right)-Math.max(r.x,s.x)>1&&Math.min(r.bottom,s.bottom)-Math.max(r.y,s.y)>1));
          const hidden=controls.filter(t=>{const r=t.getBoundingClientRect();return r.top<0 || r.right>innerWidth+1 ||r.left< -1 || (r.bottom<innerHeight&&!t.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)));}).map(t=>t.className);
          return {
            viewport:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
            overlap,hidden,links:links.length,label:a?.innerText,
            ticket:a&&getComputedStyle(a,'::before').content.includes('OFUSE'),
            fits:!!box&&box.height>=44&&box.left>=-1&&box.right<=innerWidth+1&&a.scrollWidth<=a.clientWidth+1,
            media:document.querySelectorAll('.hero video,#about video,.end-video,.hero img,#about img,.todoroki-support img,.ofuse-header-button img,.header-support img,.td-support-link img').length
          };
        });
        count++;
        if(x.viewport!==width||x.overflow>1||x.overlap||x.hidden.length||x.links!==1||!x.label||!x.ticket||!x.fits||x.media)problems.push([width,path,x]);
      }
    }finally{await ctx.close();}
  }
  console.log('OFUSE responsive',engine,JSON.stringify({devices,count,failures:problems.length}));
  for(const problem of problems.slice(0,25))console.log('OFUSE issue',JSON.stringify(problem));
  assert.equal(problems.length,0,'Mobile support, hero and navigation checks');
}
