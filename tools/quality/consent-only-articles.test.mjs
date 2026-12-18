import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {setImmediate} from 'node:timers/promises';
import test from 'node:test';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const source = read('assets/privacy-controls.js');
const pages=['murata-6981-earnings-analysis-2026','sumitomo-rubber-5110-earnings-2026','cyberlinks-3683-valuation-2026','fj-next-8935-valuation-20261201'];

async function execute(pathname, marked, allow, region=true){
  const nodes=new Map(), scriptUrls=[], requestUrls=[], stored=[], focused=[];
  const get = id => {
    if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:true,checked:false,disabled:false,setAttribute(){},focus(){focused.push(id);}});
    return nodes.get(id);
  };
  const makeElement=tag=>({
    tag, children:[], classList:{add(){}},
    append(child){this.children.push(child);},
    replaceChildren(...children){this.children=children;},
    querySelector(selector){
      if(selector==='img')return this.children.find(child=>child.tag==='img')||null;
      return null;
    }
  });
  const header={...makeElement('header'),dataset:{},outerHTML:'original'};
  const body=[];
  const document={
    currentScript:{hasAttribute:name=>marked&&name==='data-todoroki-consent-only'},
    documentElement:{lang:'ja'},readyState:'complete',
    querySelectorAll:()=>[],
    querySelector:selector=>['main h1','main p[data-reader-intro]','main p[data-reader-body]'].includes(selector)?{textContent:'article',closest:()=>null}:selector.includes('header')?header:null,
    createElement:makeElement,
    head:{append:element=>{if(element.tag==='script')scriptUrls.push(element.src);}},
    body:{append:element=>body.push(element)},
    getElementById:get,addEventListener(){}
  };
  vm.runInNewContext(source,{
    document,navigator:{},window:{},location:{pathname,reload(){throw Error('unexpected preference change');}},
    localStorage:{getItem:()=>JSON.stringify({time:Date.now(),version:1,analytics:allow,ads:allow}),setItem:(...args)=>stored.push(args)},
    fetch:async url=>{requestUrls.push(url);return {ok:true,json:async()=>({optionalAllowed:region})};},
    AbortSignal
  });
  await setImmediate();
  return {document,header,scriptUrls,requestUrls,nodes,body,stored,focused};
}

for(const slug of pages)test(`${slug}: existing opt-in never causes optional requests or header change`,async()=>{
  const html=read(slug+'.html');
  assert.match(html,/<script src="\/assets\/privacy-controls\.js" data-todoroki-consent-only defer><\/script>/);
  for(const allow of [true,false]){
    const r=await execute('/'+slug,true,allow);
    assert.equal(r.body.length,1);
    assert.deepEqual(r.scriptUrls,[]);
    assert.deepEqual(r.requestUrls,[]);
    assert.deepEqual(r.stored,[]);
    assert.equal(r.header.outerHTML,'original');
    assert.deepEqual(r.header.children,[]);
    for(const id of ['td-analytics','td-ads','td-reject','td-save'])assert.equal(r.nodes.get(id).disabled,true);
    assert.match(r.nodes.get('td-region').textContent,/このページでは広告・解析を読み込みません/);
    r.nodes.get('td-privacy-open').onclick();
    assert.equal(r.nodes.get('td-privacy-panel').hidden,false);
    assert.deepEqual(r.focused,['td-close']);
    assert.equal(r.nodes.get('td-close').disabled,false);
    r.nodes.get('td-close').onclick();
    assert.equal(r.nodes.get('td-privacy-panel').hidden,true);
  }
});

test('reviewed article still applies current consent and regional behavior',async()=>{
  const allowed=await execute('/accounting-postulates',false,true);
  assert.deepEqual(allowed.requestUrls,['/api/privacy/region']);
  assert.equal(allowed.scriptUrls.length,2);
  assert.ok(allowed.scriptUrls.some(src=>src.includes('googlesyndication.com')));
  assert.ok(allowed.scriptUrls.some(src=>src.includes('googletagmanager.com')));
  assert.notEqual(allowed.header.outerHTML,'original');
  assert.equal(allowed.header.children.length,1);
  const [link]=allowed.header.children[0].children;
  assert.equal(link.tag,'a');
  assert.equal(link.textContent,'とどろきを応援する');
  assert.equal(link.children.length,0);
  const refusal=await execute('/accounting-postulates',false,false);
  assert.deepEqual(refusal.scriptUrls,[]);
  const regional=await execute('/accounting-postulates',false,true,false);
  assert.deepEqual(regional.scriptUrls,[]);
  assert.ok(regional.nodes.get('td-ads').disabled);
});
