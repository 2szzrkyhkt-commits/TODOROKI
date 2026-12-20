// Build static localized pages from the Japanese publication, without a translation service.
import {readerPage,checkTranslation} from './reader-quality.mjs';
import {checkNames,loadDictionary,protectNames} from './company-names.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse, parseFragment, serialize} from 'parse5';
import {parse as parseScript} from 'acorn';
import {prepareReferencePage,referenceHref,withJapaneseRegister,withoutJapaneseRegister} from './references.mjs';
import {localizeLoginErrors} from './login.mjs';
import {renderContactInstructions} from './contact.mjs';
import {withLocalizedHeader} from './header.mjs';
import {supportEntry} from './support.mjs';
import {keepBookkeepingAnswerKeys} from './bookkeeping.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const here = fileURLToPath(new URL('./', import.meta.url));
const origin = 'https://todoroki-gold.com';
const locales = ['en','es','pt','zh-Hans','zh-Hant'];
const localePrefixes = [...locales,'ko'];
const names = ['English','Español','Português','简体中文','繁體中文'];
const japanese = /[ぁ-ヿ㐀-鿿]/u;
const inventory = process.argv.includes('--inventory');
const units = new Set();
const missing = new Set();
// Each Japanese source string maps to [en, es, pt, zh-Hans, zh-Hant].
// Use --inventory after the two discovery steps to list the required source strings.
// Files in dictionary/ are grouped by the first 32 SHA-256 bits modulo 32, in hex.
const strings = inventory ? null : loadDictionary(path.join(here,'dictionary'),locales);
const normalizedSources=new Map();
const read = file => normalizedSources.get(file) ?? fs.readFileSync(path.join(root,file),'utf8');
const outputs=new Map();
function write(file,text){
  if(inventory)return;
  const lang=file.split('/')[0];
  const result=locales.includes(lang) && file.endsWith('.html') ? withLocalizedHeader(text,lang,file) : text;
  outputs.set(file,file.endsWith('.html') && !locales.includes(lang) ? supportEntry(result,file) : result);
}
function flush(){
  for(const [file,text] of outputs){
    const target=path.join(root,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    const temporary=target+'.locale-tmp-'+process.pid;
    fs.writeFileSync(temporary,text);
    fs.renameSync(temporary,target);
  }
}
function nodes(parent,visit) {
  for (const node of [...(parent.childNodes || [])]) {
    if (visit(node) !== false) nodes(node,visit);
  }
}
const attr = (el,k) => el.attrs?.find(a => a.name === k)?.value;
function set(el,k,v) {
  const item=el.attrs.find(a=>a.name===k);
  if(item) item.value=v;
  else el.attrs.push({name:k,value:v});
}
function remove(el) {
  const children=el.parentNode.childNodes;
  children.splice(children.indexOf(el),1);
}
function add(el,markup) {
  const children=parseFragment(markup).childNodes;
  for(const child of children) child.parentNode=el;
  el.childNodes.push(...children);
}
function translate(value,locale) {
  const key=value.trim().replace(/\s+/g,' ');
  if((!japanese.test(key) && !/^\d+(?:\.\d+)?％$/.test(key)) || /^(?:https?:\/\/|\/)[^\s]*$|^[^\s]+\.pdf$/i.test(key)) return value;
  units.add(key);
  if(inventory) return value;
  const pageCount=/^(\d+)ページを掲載$/.exec(key);
  if(pageCount){
    const number=pageCount[1];
    const translatedCount={
      en:number+' pages listed',
      es:number+' páginas listadas',
      pt:number+' páginas listadas',
      'zh-Hans':'收录'+number+'个页面',
      'zh-Hant':'收錄'+number+'個頁面'
    }[locale];
    if(translatedCount)return value.replace(/\S[\s\S]*\S|\S/u,()=>translatedCount);
  }
  const rule=protectNames(key);
  const result=Object.hasOwn(strings,key) && strings[key][locales.indexOf(locale)];
  if(!result) {missing.add(key);return value;}
  checkNames(rule,result,locale);
  checkTranslation(key,result,locale);
  return value.replace(/\S[\s\S]*\S|\S/u,()=>result);
}
function filename(route) {return route.endsWith('/')? route.slice(1)+'index.html':route.slice(1)+'.html';}
const publishedRoutes=[...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>new URL(match[1]).pathname);
const routes=new Set(publishedRoutes.filter(route=>!localePrefixes.includes(route.split('/')[1])));
// The sign-in page is reachable from the header and intentionally stays out of the sitemap.
routes.add('/login');
function localUrl(raw,route,locale) {
  if(raw.startsWith('#'))return raw;
  const url=new URL(raw,new URL(route,origin));
  if(url.origin!==origin)return null;
  const pathname=url.pathname.replace(/\/index\.html$/,'/').replace(/\.html$/,'');
  const launch = {'/api/tools/equity':'/#equity-research-tool','/api/tools/jp':'/#japan-economy-tool','/api/tools/us':'/#us-economy-tool'};
  if(Object.hasOwn(launch, pathname))return launch[pathname];
  if(routes.has(pathname))return '/'+locale+pathname+url.search+url.hash;
  return url.pathname+url.search+url.hash;
}
function koreanPageExists(route) {
  return fs.existsSync(path.join(root,'ko',filename(route)));
}
function alternates(head,route) {
  for(const locale of ['ja',...locales,...(koreanPageExists(route)?['ko']:[]),'x-default']){
    const pathname=locale==='ja'||locale==='x-default'?route:'/'+locale+route;
    add(head,'<link rel="alternate" hreflang="'+locale+'" href="'+origin+pathname+'">');
  }
}
// A Korean article can be indexed in the Japanese directory or recommended
// alongside its Japanese counterpart. Keep its destination, localize the
// caption from the source article, and mark the destination language.
function labelKoreanEditions(html) {
  return html.replace(/(<a\b[^>]*href="\/ko\/(gmo-[a-z0-9-]+)"[^>]*>)([^<]+)<\/a>/g,
    (all,open,slug,label)=>{
      const field=label.includes('TODOROKI')?'title':'h1';
      const article=read(slug+'.html');
      const title=article.match(new RegExp('<'+field+'[^>]*>([^<]+)</'+field+'>'))?.[1];
      return title ? open+title+'<span> (KO)</span></a>' : all;
    });
}
function japaneseAlternates(route) {
  const file=filename(route);
  let source=read(file).replace(/<link\b(?=[^>]*\bhreflang=)[^>]*>\r?\n?/gi,'');
  const links=['ja',...locales,...(koreanPageExists(route)?['ko']:[]),'x-default'].map(locale=>{
    const pathname=locale==='ja'||locale==='x-default'?route:'/'+locale+route;
    return '<link rel="alternate" hreflang="'+locale+'" href="'+origin+pathname+'">';
  }).join('\n');
  if(!source.includes('/assets/language-picker.js'))source=source.replace('</head>','<script defer src="/assets/language-picker.js"></script></head>');
  if(!/<select\b[^>]*data-todoroki-language/.test(source)){
    const picker=languagePicker(route,'ja');
    if(/<\/header>/i.test(source))source=source.replace(/<\/header>/i,picker+'</header>');
    else source=source.replace(/<body\b[^>]*>/i,match=>match+picker);
  }
  return labelKoreanEditions(source).replace('</head>',links+'\n</head>');
}
function languagePicker(route,locale) {
  const choices=['ja',...locales,'ko'].map((lang,index)=>
    '<option value="'+lang+'"'+(lang===locale?' selected':'')+'>'+(['日本語',...names,'한국어'][index])+'</option>').join('');
  return '<label class="todoroki-language-picker">🌐 <select data-todoroki-language aria-label="Language">'+choices+'</select></label>';
}
const jsAssets=/^(?:boki-.*\.js|behavioral-study\.js|behavioral-decision-journal\.js|income-tax(?:-ui)?\.mjs|tax-course-.*\.mjs|tax-public-(?:feed-ui|labels)\.mjs|page-search(?:-ui)?\.mjs|header-account\.js)$/;
function localizedScript(source,locale,route,asset='') {
  // Strip source URLs from learning records before creating localized public assets.
  source=source.replace(/"(?:sourceUrl|verificationUrl|rightsUrl|licenseUrl)"\s*:\s*"https?:[^"]*"/g,match=>match.replace(/"https?:[^"]*"/,'""'));
  const tree=parseScript(source,{ecmaVersion:'latest',sourceType:'module'});
  const changes=[];
  function visit(node,parent) {
    if(!node || typeof node!=='object')return;
    if(asset.startsWith('boki-'))keepBookkeepingAnswerKeys(node,changes);
    if(node.type==='Literal' && typeof node.value==='string'){
      let value=node.value;
      if(route==='/login' && parent?.type==='VariableDeclarator' && parent.id?.name==='destination' && value==='/')value='/'+locale+'/';
      if(parent?.type==='ImportDeclaration' && value.startsWith('./') && !jsAssets.test(value.slice(2)))value='/assets/'+value.slice(2);
      if(value==='ja-JP')value=locale;
      if(value.startsWith('https://todoroki-edinet-connect.') && asset==='header-account.js')value='';
      if(!value.includes('<') && !value.includes('>') && !value.includes('://') && !/^[#./]|\.pdf$/.test(value))value=translate(value,locale);
      if(value!==node.value)changes.push([node.start,node.end,JSON.stringify(value).replaceAll('<','\\u003c')]);
    } else if(node.type==='TemplateElement' && japanese.test(node.value.raw) && !/[<>{}]/.test(node.value.raw)){
      const value=translate(node.value.cooked,locale);
      if(value!==node.value.cooked)changes.push([node.start,node.end,value.replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${')]);
    } else {
      for(const child of Object.values(node))if(Array.isArray(child))child.forEach(c=>visit(c,node));else if(child?.type)visit(child,node);
    }
  }
  visit(tree);
  for(const [start,end,value] of changes.sort((a,b)=>b[0]-a[0]))source=source.slice(0,start)+value+source.slice(end);
  return source;
}
// Japanese can join an inline link to adjacent words without whitespace.
function separateInlineWords(doc) {
  const inline=new Set(['a','abbr','b','em','i','small','span','strong','u']);
  function visit(parent){
    let previous=null;
    for(const child of parent.childNodes||[]){
      if(child.nodeName==='#text'){
        if(previous && /[\p{L}\p{N})”’]$/u.test(previous.value) && /^[\p{L}\p{N}]/u.test(child.value))child.value=' '+child.value;
        if(child.value)previous=child;
      }else if(inline.has(child.tagName)){
        const leaves=[];
        nodes(child,n=>{if(n.nodeName==='#text' && n.value)leaves.push(n);});
        if(previous && leaves.length && /[\p{L}\p{N})”’]$/u.test(previous.value) && /^[\p{L}\p{N}]/u.test(leaves[0].value))leaves[0].value=' '+leaves[0].value;
        visit(child);
        if(leaves.length)previous=leaves.at(-1);
      }else{
        previous=null;
        if(child.tagName!=='style'&&child.tagName!=='script')visit(child);
      }
    }
  }
  visit(doc);
}
function localDocument(route,locale) {
  const doc=parse(read(filename(route)),{scriptingEnabled:false});
  const finishReferences=prepareReferencePage(doc,route,locale,{read,translate,write});
  const metaPath='/'+locale+route;
  const nativeTitles=new WeakSet();
  let head,header,hasPicker=false,hasLanguageScript=false;
  nodes(doc,node=>{
    const tag=node.tagName;
    if(node.nodeName==='#text'){
      if(nativeTitles.has(node.parentNode) && !/[ぁ-ゖァ-ヶ]/u.test(node.value))return;
      if(node.parentNode.tagName!=='style' && node.parentNode.tagName!=='script' &&
        !(node.parentNode.tagName==='option' && ['ja',...locales].includes(attr(node.parentNode,'value'))))
        node.value=translate(node.value,locale);
      return;
    }
    if(!tag)return;
    if(tag==='html'){set(node,'lang',locale);set(node,'data-localized-content','');}
    if(tag==='head')head=node;
    if(tag==='header'&&!header)header=node;
    if(tag==='select'&&attr(node,'data-todoroki-language')!==undefined)hasPicker=true;
    if(tag==='option'&&node.parentNode?.attrs?.some(a=>a.name==='data-todoroki-language')){
      node.attrs=node.attrs.filter(a=>a.name!=='selected');
      if(attr(node,'value')===locale)set(node,'selected','');
    }
    if(tag==='link'){
      if(attr(node,'hreflang')){remove(node);return false;}
      if(attr(node,'rel')==='canonical')set(node,'href',origin+metaPath);
    }
    if(tag==='meta'){
      if(route.startsWith('/gmo-')&&attr(node,'property')==='og:locale')
        set(node,'content',({en:'en_US',es:'es_ES',pt:'pt_BR','zh-Hans':'zh_CN','zh-Hant':'zh_TW'})[locale]);
      if(attr(node,'property')==='og:url')set(node,'content',origin+metaPath);
      if(['description','og:title','og:description','twitter:title','twitter:description'].includes(attr(node,'name')||attr(node,'property')))
        set(node,'content',translate(attr(node,'content')||'',locale));
    }
    if(tag==='aside'&&(attr(node,'aria-label')||'').includes('広告') || attr(node,'class')?.split(/\s+/).some(c=>['ofuse-header-slot','article-ofuse','affiliate-ad','td-support-fallback','todoroki-support'].includes(c))){remove(node);return false;}
    if(tag==='a'){
      const href=attr(node,'href');
      // Foreign catalogue entries already use their destination's original title.
      // Identify them before rewriting Japanese article paths to the target locale.
      if(route==='/site-map' && href?.startsWith('/') && localePrefixes.includes(href.split('/')[1])){
        nativeTitles.add(node);
        if(!node.childNodes.some(n=>/[ぁ-ゖァ-ヶ]/u.test(n.value||'')))set(node,'lang',href.split('/')[1]);
      }
      if(attr(node,'data-edinet-connect')!==undefined){remove(node);return false;}
      if(href){
        if(node.parentNode && attr(node.parentNode,'id')==='home-article-catalog')set(node,'data-article-path',href);
        let target=localUrl(href,route,locale);
        if(target===null && route==='/us-equity' && attr(node,'id')==='us-equity-launch')target='/us-equity#us-equity-launch';
        // An unavailable sharing action must not look like a live button.
        if(target===null&&node.childNodes?.some(n=>n.value?.trim()==='LINEで送る')){
          remove(node);
          return false;
        }
        if(target===null){
          node.nodeName=node.tagName='span';
          node.attrs=node.attrs.filter(a=>!['href','target','rel','download','onclick'].includes(a.name));
        }else {
          if(target.startsWith('/pdf/')||target.startsWith('/pdf-viewer'))target=referenceHref(target,locale,{download:attr(node,'download')!==undefined});
          set(node,'href',target);
        }
      }
    }
    for(const attribute of node.attrs){
      if(['alt','title','placeholder','aria-label','data-explanation','data-feedback'].includes(attribute.name))
        attribute.value=translate(attribute.value,locale);
      if(['src','poster'].includes(attribute.name)&&!/^([a-z]+:|\/|#)/i.test(attribute.value))
        attribute.value=new URL(attribute.value,new URL(route,origin)).pathname;
    }
    if(tag==='script'){
      const src=attr(node,'src');
      if(src){
        const name=src.split('/').at(-1).split('?')[0];
        if(name==='privacy-controls.js')set(node,'data-todoroki-no-support','');
        if(name==='language-picker.js')hasLanguageScript=true;
        if(jsAssets.test(name))set(node,'src','/assets/locales/'+locale+'/'+name);
        return false;
      }
      const text=node.childNodes[0];if(!text)return false;
      const type=attr(node,'type')||'';
      if(type==='application/ld+json'){
        const schema=JSON.parse(text.value);
        function walk(value){
          if(!value||typeof value!=='object')return;
          for(const [key,val] of Object.entries(value)){
            if(key==='inLanguage')value[key]=locale;
            else if(['headline','description','name','text','articleSection'].includes(key)&&typeof val==='string')value[key]=translate(val,locale);
            else if((['url','@id'].includes(key)||(route.startsWith('/gmo-')&&key==='mainEntityOfPage'))&&typeof val==='string'&&val.startsWith(origin))value[key]=origin+localUrl(val,route,locale);
            else walk(val);
          }
        }
        walk(schema);text.value=JSON.stringify(schema).replaceAll('<','\\u003c');return false;
      }
      if(type==='application/json'){
        if(attr(node,'id')==='archive-article-data'){
          const data=JSON.parse(text.value);
          for(const entry of data.candidates){entry.title=translate(entry.title,locale);entry.destination=localUrl(entry.url,route,locale);}
          text.value=JSON.stringify(data).replaceAll('<','\\u003c');
        }
      }else if(!type || type==='module' || type==='text/javascript'){
        text.value=localizedScript(text.value,locale,route);
        if(route==='/login')text.value=localizeLoginErrors(text.value,locale,translate,read('worker.js'));
      }
      return false;
    }
  });
  alternates(head,route);
  add(head,'<link rel="stylesheet" href="/assets/localized-content.css">');
  const tables=[];
  nodes(doc,node=>{if(node.tagName==='table')tables.push(node);});
  for(const table of tables){
    const parent=table.parentNode;
    const wrapper=parseFragment('<div class="localized-table-scroll"></div>').childNodes[0];
    wrapper.parentNode=parent;
    parent.childNodes[parent.childNodes.indexOf(table)]=wrapper;
    table.parentNode=wrapper;
    wrapper.childNodes.push(table);
  }
  if(!hasPicker){
    if(header)add(header,languagePicker(route,locale));
    else {let body;nodes(doc,n=>{if(n.tagName==='body')body=n;});if(body)add(body,languagePicker(route,locale));}
  }
  if(!hasLanguageScript)add(head,'<script defer src="/assets/language-picker.js"></script>');
  finishReferences?.();
  if(route==='/contact')renderContactInstructions(doc,locale);
  if(['en','es','pt'].includes(locale))separateInlineWords(doc);
  return serialize(doc);
}
normalizedSources.set('sources.html',withoutJapaneseRegister(read('sources.html')));
for(const route of routes){
  const file=filename(route);
  const source=japaneseAlternates(route);
  normalizedSources.set(file,source);
  write(file,source);
}
for(const locale of inventory?['en']:locales){
  for(const name of fs.readdirSync(path.join(root,'assets')).filter(name=>jsAssets.test(name))){
    write('assets/locales/'+locale+'/'+name, localizedScript(read('assets/'+name),locale,'/',name));
  }
  for(const route of routes)write(locale+'/'+filename(route),localDocument(route,locale));
}
// This non-indexed Japanese viewer is also reached from the PDF library.
if(!inventory && !outputs.has('pdf-viewer.html'))write('pdf-viewer.html',read('pdf-viewer.html'));
// Retain foreign-language articles that have no individual Japanese HTML equivalent.
if(!inventory){
  for(const route of publishedRoutes){
    const file=filename(route);
    if(localePrefixes.includes(route.split('/')[1])&&!outputs.has(file))write(file,read(file));
  }
}
if(inventory)process.stdout.write(JSON.stringify([...units].sort()));
else if(missing.size)throw Error('Missing translations for '+missing.size+' strings: '+JSON.stringify([...missing].sort()));
else {
  write('sources.html',withJapaneseRegister(read('sources.html')));
  // Iterate actual HTML outputs, including readings emitted by references.mjs
  // before the final sitemap is written. The login and PDF viewers are not listed.
  for(const [file,html] of outputs){
    if(!file.endsWith('.html')||/(^|\/)(login|pdf-viewer)\.html$/.test(file))continue;
    const route='/'+file.replace(/(^|\/)index\.html$/,'$1').replace(/\.html$/,'');
    outputs.set(file,readerPage(route,html));
  }
  flush();
  console.log('Built '+routes.size+' pages in each of '+locales.length+' languages.');
}
