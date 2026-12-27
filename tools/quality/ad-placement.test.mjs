import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {setImmediate} from 'node:timers/promises';

const source = fs.readFileSync(new URL('../../assets/privacy-controls.js', import.meta.url), 'utf8');
const articles = ['accounting-postulates', 'us-pce-october-2026', 'company-data-leak-prevention', 'ceo-profiles-by-industry', 'password-copy-paste-security'];
// No network or outbound visits. Exercise all three closures, including the
// shared header, with the same stored choices used on a return visit.
async function visit(pathname, {lang='ja', consentOnly=false, region=true, gpc=false,
                               ads=true, analytics=true, empty=null, hidden=null, missing=null, control=false, count=0}={}) {
  const scripts=[], nodes=new Map(), header={dataset:{},outerHTML:'original',querySelector:()=>({querySelector:()=>true})};
  let saved;
  const el=()=>({style:{}, append(){}, before(){}, addEventListener(){}, setAttribute(){},focus(){}});
  const banners=Array.from({length:count},()=>({...el(),closest:el,dataset:{consentSrc:'fixture'}}));
  const doc={
    currentScript:{hasAttribute:name=>consentOnly&&name==='data-todoroki-consent-only'},
    documentElement:{lang,hasAttribute:()=>false},readyState:'complete',
    createElement:tag=>({...el(),tag}),addEventListener(){},
    head:{append:n=>{if(n.tag==='script')scripts.push(n.src)}},body:el(),
    getElementById:id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)},
    querySelector:s=>s===missing?null:['main h1','main p[data-reader-intro]','main p[data-reader-body]'].includes(s)?{textContent:empty===s?' ':'article',closest:()=>hidden===s?{}:null}:s==='header.site-header'?header:s.startsWith('main ')&&control?el():null,
    querySelectorAll:s=>s.includes('trafficgate')?banners:[]
  };
  vm.runInNewContext(source,{
    document:doc,location:{pathname,reload(){}},window:{},navigator:{globalPrivacyControl:gpc},
    localStorage:{getItem:()=>JSON.stringify({time:Date.now(),version:1,ads,analytics}),
      setItem:(_,value)=>{saved=JSON.parse(value)}},AbortSignal,
    fetch:async url=>{assert.equal(url,'/api/privacy/region');return {ok:true,json:async()=>({optionalAllowed:region})}}
  });
  await setImmediate();
  nodes.get('td-save').onclick();
  return {auto:scripts.filter(u=>u.includes('adsbygoogle')).length,
    ga:scripts.filter(u=>u.includes('gtag/js')).length,
    images:banners.filter(n=>n.src).length, lazy:banners[0]?.loading, saved, header};
}

test('only reviewed Japanese narrative pages can load the existing tag once',async()=>{
  for(const name of articles){
    const html=fs.readFileSync(new URL('../../'+name+'.html',import.meta.url),'utf8');
    assert.doesNotMatch(html,/data-consent-src|rel="[^"]*sponsored|data-todoroki-consent-only/);
    for(const ext of ['', '/', '.html']) assert.equal((await visit('/'+name+ext)).auto,1);
    for(const key of ['intro','body']){
      assert.equal(html.split('data-reader-'+key).length,2);
    }
    for(const selector of ['main h1','main p[data-reader-intro]','main p[data-reader-body]']){
      for(const reason of ['empty','hidden','missing']){
        assert.equal((await visit('/'+name,{[reason]:selector})).auto,0,name+' '+selector+' '+reason);
      }
    }
    for(const options of [{control:true},{count:1},{ads:false},{consentOnly:true},{gpc:true},{region:false}]){
      assert.equal((await visit('/'+name,options)).auto,0);
    }
  }
});

test('tools, administration, search and unknown routes have no auto ads',async()=>{
  for(const path of ['/','/index.html','/compound-interest/','/break-even/','/calculators/',
    '/api/tools/jp','/api/tools/us','/api/tools/equity','/us-equity','/admin','/private',
    '/internal/report','/sources','/current-affairs','/financial-literacy/','/pdf-library','/pdf-viewer','/site-map','/unknown','/foo/accounting-postulates']){
    const r=await visit(path);
    assert.equal(r.auto,0,path);
    assert.equal(r.ga,1,path);
    assert.equal(r.saved.ads,true,'preserve site choice on ad-free page');
  }
});

test('affiliate image remains lazy, separate from AdSense and subject to consent',async()=>{
  const r=await visit('/price-value',{count:1});
  assert.equal(r.images,1);assert.equal(r.lazy,'lazy');assert.equal(r.auto,0);
  for(const path of ['/','/index.html'])assert.equal((await visit(path,{count:1})).images,1);
  for(const options of [{ads:false},{region:false},{gpc:true},{count:2},{consentOnly:true}]){
    assert.equal((await visit('/price-value',{count:1,...options})).images,0);
  }
  for(const path of ['/admin','/login','/dashboard','/api/tools/equity','/private/view','/us-equity']){
    assert.equal((await visit(path,{count:1})).images,0);
  }
});

test('all six translated paths stay free of ad requests, including Korean header',async()=>{
  for(const lang of ['en','es','pt','zh-Hans','zh-Hant','ko']){
    const r=await visit('/'+lang+'/accounting-postulates',{lang});
    assert.equal(r.auto,0);assert.equal(r.ga,1);
    assert.equal((await visit('/'+lang+'/price-value',{lang,count:1})).images,0);
    if(lang==='ko')assert.equal(r.header.outerHTML,'original');
  }
});
