// Run against the site after the normal build, using only local assets.
import {verifyCompanies} from './verify-companies.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'parse5';

const root=fileURLToPath(new URL('../../',import.meta.url));
const origin='https://todoroki-gold.com';
const locales=['en','es','pt','zh-Hans','zh-Hant'];
const localePrefixes=[...locales,'ko'];
const file=route=>path.join(root,route.endsWith('/')?route+'index.html':route+'.html');
const read=route=>parse(fs.readFileSync(file(route),'utf8'),{scriptingEnabled:false});
function entries(doc){
  const result=[];
  function visit(node){
    if(node.tagName)result.push(node);
    for(const child of node.childNodes||[])visit(child);
  }
  visit(doc);
  return result;
}
const attr=(node,key)=>node.attrs?.find(a=>a.name===key)?.value;
const canonical=nodes=>nodes.filter(n=>n.tagName==='link'&&attr(n,'rel')==='canonical').map(n=>attr(n,'href'));
const alternates=nodes=>new Map(nodes.filter(n=>n.tagName==='link'&&attr(n,'hreflang')).map(n=>[attr(n,'hreflang'),attr(n,'href')]));
const paths=new Set([...fs.readFileSync(path.join(root,'sitemap.xml'),'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname));
const sources=[...paths].filter(route=>!localePrefixes.includes(route.split('/')[1]));
const destinations=new Map();
function checkLink(href,page){
  const url=new URL(href,origin+page);
  assert.equal(url.origin,origin,page+' '+href);
  const pathname=decodeURIComponent(url.pathname);
  if(pathname.startsWith('/api/'))return;
  if(!destinations.has(pathname)){
    const target=path.join(root,pathname);
    const candidates=[target,target+'.html',path.join(target,'index.html')];
    destinations.set(pathname,candidates.find(file=>fs.existsSync(file)&&fs.statSync(file).isFile()));
  }
  assert(destinations.get(pathname),page+' points to missing '+href);
}
let localized=0;
for(const route of [...sources,'/login']){
  const source=entries(read(route));
  const koTarget='/ko'+route;
  const koPublished=paths.has(koTarget);
  assert.equal(alternates(source).get('ko'),koPublished?origin+koTarget:undefined,route+' Korean alternate');
  for(const lang of locales){
    const target='/'+lang+route;
    const nodes=entries(read(target));
    assert.equal(attr(nodes[0],'lang'),lang,target);
    assert.equal(alternates(source).get(lang),origin+target,target);
    assert.equal(alternates(nodes).get('ja'),origin+route,target);
    assert.equal(alternates(nodes).get('ko'),koPublished?origin+koTarget:undefined,target+' Korean alternate');
    if(route==='/login'){
      assert(!paths.has(target));
      assert(nodes.some(n=>n.tagName==='meta'&&attr(n,'name')==='robots'&&attr(n,'content').includes('noindex')));
    }else{
      assert(paths.has(target),target);
      assert.deepEqual(canonical(nodes),[origin+target],target);
    }
    for(const node of nodes){
      const href=node.tagName==='a'?attr(node,'href'):node.tagName==='form'?attr(node,'action'):null;
      if(href)checkLink(href,target);
    }
    for(const tag of ['table','tr','th','td']){
      const count=group=>group.filter(n=>n.tagName===tag).length;
      assert.equal(count(nodes),count(source),target+' '+tag);
    }
    if(route==='/'){
      const catalog=ns=>ns.find(n=>attr(n,'id')==='home-article-catalog').childNodes.filter(n=>n.tagName==='a');
      assert.deepEqual(catalog(nodes).map(n=>attr(n,'data-article-path')),catalog(source).map(n=>attr(n,'href')));
    }
    localized++;
  }
}
for(const lang of locales){
  assert(!paths.has('/'+lang+'/pdf-viewer'));
  for(const route of paths)if(route.startsWith('/'+lang+'/pdf-readings/')){
    const nodes=entries(read(route));
    assert.deepEqual(canonical(nodes),[origin+route]);
    assert(nodes.some(n=>n.tagName==='section'&&attr(n,'id')==='page-1'));
  }
}
console.log('Verified '+localized+' localized HTML pages and '+[...paths].filter(s=>s.includes('/pdf-readings/')).length+' PDF reading editions.');
for(const route of [...paths].filter(route=>route==='/ko/'||route.startsWith('/ko/'))){
  const nodes=entries(read(route));
  assert.equal(attr(nodes[0],'lang'),'ko',route+' lang');
  assert.deepEqual(canonical(nodes),[origin+route],route+' canonical');
  assert(alternates(nodes).has('ko'),route+' self alternate');
}
assert(![...paths].some(route=>/^\/(?:en|es|pt|zh-Hans|zh-Hant)\/ko\//.test(route)),'Korean routes must not become source routes for other locales');

const sectionIds=['latest-articles','articles','themes','pdf-library','study','company-analysis'];
const byClass=(nodes,token)=>nodes.filter(n=>attr(n,'class')?.split(/\s+/).includes(token));
let headers=0;
for(const lang of locales){
  const peerRoutes=[...paths].filter(route=>route.startsWith('/'+lang+'/'));
  for(const route of [...peerRoutes,'/'+lang+'/login','/'+lang+'/pdf-viewer']){
    const nodes=entries(read(route));
    const header=byClass(nodes,'site-header').filter(n=>n.tagName==='header');
    assert.equal(header.length,1,route+' shared site header');
    const controls=entries(header[0]);
    const expected=sectionIds.map(id=>'/'+lang+'/#'+id);
    for(const mode of ['desktop-links','mobile-links']){
      const [nav]=byClass(controls,mode);
      assert(nav,route+' '+mode);
      const links=entries(nav).filter(n=>n.tagName==='a').map(n=>attr(n,'href'));
      assert.deepEqual(links,expected,route+' '+mode+' destinations');
    }
    assert(controls.some(n=>n.tagName==='select'&&attr(n,'data-todoroki-language')!==undefined),route+' language picker');
    assert(controls.some(n=>n.tagName==='option'&&attr(n,'value')==='ko'),route+' Korean language option');
    assert(controls.some(n=>n.tagName==='a'&&attr(n,'href')==='/'+lang+'/login'),route+' sign-in');
    assert(controls.some(n=>n.tagName==='a'&&attr(n,'href')==='/#todoroki-support'),route+' existing Japanese support entry');
    headers++;
  }
}
console.log('Verified shared desktop and mobile navigation on '+headers+' pages.');
// Every built language and page type needs just one visible entry before scripts run.
const supportPages=new Set([...paths,'/login','/pdf-viewer',...locales.flatMap(l=>['/'+l+'/login','/'+l+'/pdf-viewer'])]);
for(const route of supportPages){
  const nodes=entries(read(route));
  if(paths.has(route)){
    const lang=route.split('/')[1];
    const policy=(locales.includes(lang)?'/'+lang:'')+'/privacy';
    assert(paths.has(policy),route+' policy destination missing in final sitemap');
    assert(nodes.some(n=>n.tagName==='a' && [policy,origin+policy].includes(attr(n,'href'))),
      route+' missing policy link after final sitemap generation');
  }
  const buttons=nodes.filter(n=>n.tagName==='a' && ['/#todoroki-support','https://ofuse.me/todoroki_gold'].includes(attr(n,'href')));
  assert.equal(buttons.length,1,route+' support entry');
  const [link]=buttons;
  assert(['header-support','ofuse-header-button','article-ofuse-link','td-support-link'].some(c=>byClass([link],c).length),route+' shared support style');
  assert(!entries(link).some(n=>n.tagName==='img'),route+' old image in support entry');
  assert(nodes.some(n=>n.tagName==='link' && /^\/assets\/(site-header|support-button)\.css(\?|$)/.test(attr(n,'href')||'')),route+' missing shared button CSS');
  assert(!nodes.some(n=>n.attrs?.some(a=>['src','href','poster'].includes(a.name) && /(?:bull-mobile\.mp4|todoroki-hero-clean\.mp4|market-open\.webp|site-motion\.js|todoroki-ofuse-button-3\.png)(?:\?|$)/i.test(a.value))),route+' retired bull asset');
}
console.log('Verified OFUSE controls and retired media on '+supportPages.size+' HTML pages.');
verifyCompanies({paths,entries,read,attr,canonical,alternates,origin,locales});

// The three entry lessons once shared most of their text in one language.
// Check the actual generated paragraphs. Shared navigation, lists of links and
// labels do not count. This is an editorial regression check, not a ranking rule.
function lessonParagraphs(route) {
  const main=entries(read(route)).find(n=>n.tagName==='main');
  assert(main,route+' missing main');
  const skip=new Set(['nav','aside','header','footer','script','style','a','button','template','noscript']);
  function excluded(node){
    return skip.has(node.tagName)||attr(node,'hidden')!==undefined||attr(node,'aria-hidden')==='true';
  }
  function text(node){
    if(excluded(node))return '';
    return node.nodeName==='#text'?node.value:(node.childNodes||[]).map(text).join('');
  }
  const paragraphs=new Set();
  function collect(node){
    if(excluded(node))return;
    if(node.tagName==='p'){
      const value=text(node).normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase();
      if(value)paragraphs.add(value);
      return;
    }
    for(const child of node.childNodes||[])collect(child);
  }
  collect(main);
  return paragraphs;
}
let checkedLessons=0;
for(const lang of ['',...locales,'ko']){
  const lessons=['investment','price-value','margin-of-safety']
    .map(name=>(lang?'/'+lang:'')+'/'+name)
    .filter(route=>lang!=='ko'||paths.has(route));
  const sets=lessons.map(lessonParagraphs);
  for(const [i,paragraphs] of sets.entries()){
    let unique=0,total=0;
    for(const p of paragraphs){
      total+=p.length;
      if(!sets.some((other,j)=>j!==i&&other.has(p)))unique+=p.length;
    }
    assert(unique*2>total,lessons[i]+' needs review: empty or mostly reused lesson paragraphs');
    checkedLessons++;
  }
}
console.log('Checked distinct explanatory paragraphs in '+checkedLessons+' investment lessons.');
