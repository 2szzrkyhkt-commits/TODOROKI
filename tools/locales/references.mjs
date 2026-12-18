// These pages already contain the source entries in first-response HTML.
// Filter the localized entries themselves so JavaScript cannot restore an older collection.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {parseFragment} from 'parse5';

const root = new URL('../../', import.meta.url);
const locales = ['en','es','pt','zh-Hans','zh-Hant'];
const names = ['English','Español','Português','简体中文','繁體中文'];
const editions = JSON.parse(fs.readFileSync(new URL('./pdf-editions.json',import.meta.url)));
const catalog = JSON.parse(fs.readFileSync(new URL('assets/pdf-catalog.json',root)));
const register = JSON.parse(fs.readFileSync(new URL('assets/source-register.json',root))).pdfs;
const notices = new Set(['/company-comparison-method','/accounting-materials-update']);
const blocked = new Map(register.filter(row => row.withheld)
  .map(row => [row.file.normalize('NFC'),notices.has(row.replacement) ? row.replacement : null]));
const fileKeys = new Map(Object.keys(catalog).map(file => [file.normalize('NFC'),file]));
const namePairs = JSON.parse(fs.readFileSync(new URL('assets/language-picker.js',root),'utf8')
  .match(/const pdfNames=(\{[^\n]*\});/)[1]);
const translatedNames = new Map(Object.entries(namePairs).map(([k,v]) => [k.normalize('NFC'),v]));
const readingFor = new Map(editions.map(e=>[('/pdf/'+e.file).normalize('NFC'),e]));
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const original = file => '/pdf/'+encodeURIComponent(file);
const readingPath = (e,lang) => '/'+lang+'/pdf-readings/'+e.slug+'/';
const labels = {
  view:['Read PDF →','Leer PDF →','Ler PDF →','阅读 PDF →','閱讀 PDF →'],
  read:['Read full translation →','Leer la traducción completa →','Ler a tradução completa →','阅读完整译文 →','閱讀完整譯文 →'],
  original:['Japanese PDF','PDF en japonés','PDF em japonês','日语原版 PDF','日文原版 PDF'],
  save:['Save Japanese PDF ↓','Guardar el PDF en japonés ↓','Salvar o PDF em japonês ↓','保存日语原版 PDF ↓','儲存日文原版 PDF ↓'],
  library:['PDF library','Biblioteca PDF','Biblioteca de PDFs','PDF 资料库','PDF 資料庫'],
  page:['Page','Página','Página','页','頁'],
  full:['Full-text translation of the Japanese PDF','Traducción íntegra del PDF japonés','Tradução integral do PDF japonês','日语原版 PDF 全文翻译','日文原版 PDF 全文翻譯'],
  print:['Print or save as PDF','Imprimir o guardar como PDF','Imprimir ou salvar como PDF','打印或另存为 PDF','列印或另存為 PDF'],
  all:['All','Todas','Todas','全部','全部'],
  unavailable:['Publication status','Estado de publicación','Situação da publicação','发布状态','發佈狀態']
};
const label = (name,lang) => labels[name][locales.indexOf(lang)];
function referenceNav(locale) {
  return '<nav class="reference-nav" aria-label="PDF"><a id="home" href="/'+locale+'/">TODOROKI</a>'+
    '<span aria-hidden="true"> / </span><a id="back" href="/'+locale+'/pdf-library">'+esc(label('library',locale))+'</a></nav>';
}
const get = (node,key) => node.attrs?.find(a=>a.name===key)?.value;
function set(node,key,value) {
  const existing=node.attrs.find(a=>a.name===key);
  if(existing)existing.value=value; else node.attrs.push({name:key,value});
}
function find(node,predicate) {
  if(predicate(node))return node;
  for(const child of node.childNodes||[]){const match=find(child,predicate);if(match)return match;}
}
const byId=(doc,id)=>find(doc,n=>get(n,'id')===id);
const text=node=>node?.nodeName==='#text'?node.value:(node?.childNodes||[]).map(text).join('');
function content(node,markup) {
  node.childNodes=parseFragment(markup).childNodes;
  node.childNodes.forEach(child=>child.parentNode=node);
}
function script(scriptNode) {
  set(scriptNode,'src','/assets/reference-filters.js');
  set(scriptNode,'defer','');
  scriptNode.childNodes=[];
}
function realFile(raw) {
  if(typeof raw!=='string'||!/^\/pdf\/[^?#]+\.pdf$/u.test(raw))return null;
  const file=fileKeys.get(raw.normalize('NFC'));
  return file&&!blocked.has(file.normalize('NFC'))?file:null;
}
function targetFor(raw,locale) {
  const file=realFile(raw);
  if(!file||file.split('/').length!==3)return null;
  const name=translatedNames.get(file.split('/').pop().normalize('NFC'));
  const translated= name && realFile('/pdf/'+locale+'/'+name);
  return {file,translated,edition:readingFor.get(file.normalize('NFC'))};
}
function viewer(file,locale) {
  return '/'+locale+'/pdf-viewer.html?'+new URLSearchParams({file,lang:locale});
}
export function referenceHref(href,locale,{download=false}={}) {
  const url=new URL(href,'https://todoroki-gold.com');
  if(url.origin!=='https://todoroki-gold.com')return href;
  const view=/^\/pdf-viewer(?:\.html)?$/.test(url.pathname);
  if(!view&&!url.pathname.startsWith('/pdf/'))return href;
  const raw=view?url.searchParams.get('file'):url.pathname;
  if(!raw)return href;
  let decoded;
  try{decoded=decodeURIComponent(raw);}catch{return href;}
  const notice=blocked.get(decoded.normalize('NFC'));
  if(notice)return '/'+locale+notice;
  const match=targetFor(decoded,locale);
  if(!match)return href;
  if(match.edition&&!download)return readingPath(match.edition,locale)+url.hash.replace(/^#page=(\d+)$/i,'#page-$1');
  if(!view)return encodeURI(match.translated||match.file)+url.hash;
  url.searchParams.set('file',match.translated||match.file);
  url.searchParams.set('lang',locale);
  return '/'+locale+'/pdf-viewer.html?'+url.searchParams+url.hash;
}
function generateReadings(locale,translate,write) {
  for(const edition of editions){
    const raw=fs.readFileSync(new URL('pdf/'+encodeURIComponent(edition.file),root));
    if(createHash('sha256').update(raw).digest('hex')!==edition.sha256)
      throw Error('PDF text needs to be resynchronized: '+edition.file);
    const tr=value=>esc(translate(value,locale));
    const canonical='https://todoroki-gold.com'+readingPath(edition,locale);
    const originalLink=original(edition.file);
    const title=tr(edition.title);
    const sections=edition.pages.map((page,index)=>{
      const sourcePage=index+1;
      const pageLabel=(locale.startsWith('zh')?'第 '+sourcePage+' '+label('page',locale):label('page',locale)+' '+sourcePage);
      const blocks=page.map(([kind,copy])=>{
        const tag=kind==='h'?'h3':'p';
        return '<'+tag+'>'+tr(copy)+'</'+tag+'>';
      }).join('\n');
      return '<section id="page-'+sourcePage+'"><h2>'+pageLabel+'</h2>'+blocks+
        '<p><a hreflang="ja" href="'+originalLink+'#page='+sourcePage+'">'+esc(label('original',locale))+' · '+pageLabel+'</a></p></section>';
    }).join('\n');
    const switches=locales.map((lang,i)=>'<a lang="'+lang+'" hreflang="'+lang+'" href="'+readingPath(edition,lang)+'">'+names[i]+'</a>').join(' · ');
    const alternates=[...['ja','x-default'].map(lang=>
      '<link rel="alternate" hreflang="'+lang+'" href="https://todoroki-gold.com'+originalLink+'">'),
      ...locales.map(lang=>'<link rel="alternate" hreflang="'+lang+'" href="https://todoroki-gold.com'+readingPath(edition,lang)+'">')].join('\n');
    const result='<!doctype html><html lang="'+locale+'" data-localized-content><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<title>'+title+' | TODOROKI</title><meta name="description" content="'+esc(label('full',locale))+' · '+title+'"><link rel="canonical" href="'+canonical+'">'+alternates+
      '<link rel="stylesheet" href="/assets/reference-reading.css"><script src="/assets/privacy-controls.js" data-todoroki-consent-only defer></script><script defer src="/assets/language-picker.js"></script><script defer src="/assets/reference-reading.js"></script></head><body><header></header>'+
      '<main id="main-content" class="reference-reading">'+referenceNav(locale)+'<h1>'+title+'</h1><p>'+esc(label('full',locale))+' <span class="source-link">· <a hreflang="ja" href="'+originalLink+'">'+esc(label('original',locale))+'</a></span></p><noscript><nav>'+switches+'</nav></noscript><button type="button" id="print-reading" hidden>'+esc(label('print',locale))+'</button>'+sections+'</main></body></html>';
    write(readingPath(edition,locale).slice(1)+'index.html',result);
  }
}
function makeViewer(locale,write) {
  const index=locales.indexOf(locale);
  // The shared viewer resolves only catalog files on this origin. The surrounding
  // localized links are first-response HTML and work independently of the embed.
  const status=['Loading PDF…','Cargando PDF…','Carregando PDF…','正在加载 PDF…','正在載入 PDF…'][index];
  const source=['Sources and verification','Fuentes y verificación','Fontes e verificação','资料来源与核对情况','資料來源與查核情況'][index];
  const html='<!doctype html><html lang="'+locale+'" data-localized-content><head><meta charset="utf-8"><meta name="robots" content="noindex,follow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PDF | TODOROKI</title><link rel="stylesheet" href="/assets/reference-reading.css">'+
    '<script defer src="/assets/language-picker.js"></script><script defer src="/assets/pdf-viewer.js"></script></head><body><header></header>'+
    '<main id="main-content" class="reference-viewer">'+referenceNav(locale)+'<h1 id="title">PDF</h1><p id="help"></p><p id="status" role="status">'+status+'</p><p class="reference-actions"><a id="direct" hidden></a> <a id="download" hidden></a> <a id="article" hidden></a></p><div id="document"></div><p><a id="pdf-source-link" href="/'+locale+'/sources">'+source+'</a></p></main></body></html>';
  write(locale+'/pdf-viewer.html',html);
}
function setupLibrary(doc,locale,translate,write) {
  const finalize=[];
  const languageMap={};
  const grid=byId(doc,'grid');
  const renderer=find(doc,n=>n.tagName==='script'&&!get(n,'src')&&text(n).includes('const titleMap'));
  if(!grid||!renderer)throw Error('Missing PDF library source or renderer');
  script(renderer);
  const controls=find(doc,n=>get(n,'src')==='/assets/library-controls.js');
  if(controls)controls.parentNode.childNodes.splice(controls.parentNode.childNodes.indexOf(controls),1);
  for(const card of grid.childNodes.filter(n=>n.tagName==='article')){
    const tag=find(card,n=>get(n,'class')==='tag');
    const download=find(card,n=>n.tagName==='a'&&get(n,'download')!==undefined);
    const open=find(card,n=>n.tagName==='a'&&get(n,'href')?.startsWith('/pdf-viewer'));
    const match=targetFor(decodeURIComponent(get(download,'href')),locale);
    if(!match||(!match.edition&&!match.translated))throw Error('Missing PDF edition for '+get(download,'href'));
    const baseName=match.file.slice(5);
    languageMap[baseName]={ja:match.file};
    for(const lang of locales){
      const peer=targetFor(match.file,lang);
      languageMap[baseName][lang]=peer.edition?readingPath(peer.edition,lang):peer.translated;
    }
    set(card,'data-filter',text(tag));
    set(card,'data-keywords',match.file.split('/').at(-1));
    finalize.push(()=>{
    set(open,'href',match.edition?readingPath(match.edition,locale):viewer(match.translated,locale));
    content(open,esc(label(match.edition?'read':'view',locale)));
    set(download,'href',encodeURI(match.translated||match.file));
    set(download,'download',(match.translated||match.file).split('/').pop());
    if(match.edition) {
      set(download,'hreflang','ja');
      content(download,esc(label('save',locale)));
    }
    });
  }
  if(locale===locales[0])write('assets/reference-editions.json',JSON.stringify(languageMap));
  generateReadings(locale,translate,write);makeViewer(locale,write);
  return ()=>finalize.forEach(apply=>apply());
}
function setupGlossary(doc,locale) {
  const list=byId(doc,'entries');
  const renderer=find(doc,n=>n.tagName==='script'&&!get(n,'src')&&text(n).includes('const entries='));
  if(!list||!renderer)throw Error('Missing glossary source or renderer');
  // Later Japanese editions place additional entries after the original list.
  // Keep all terms in publication order inside the searchable collection.
  const entries=[];
  function collect(node) {
    if(get(node,'class')?.split(/\s+/).includes('entry'))entries.push(node);
    else for(const child of node.childNodes||[])collect(child);
  }
  collect(doc);
  for(const entry of entries){
    const siblings=entry.parentNode.childNodes;
    siblings.splice(siblings.indexOf(entry),1);
    list.childNodes.push(entry);
    entry.parentNode=list;
  }
  script(renderer);
}
function setupSources(doc,locale,translate) {
  const renderer=find(doc,n=>get(n,'src')==='/assets/source-register.js');
  script(renderer);
  const notice=find(doc,n=>n.tagName==='p'&&text(n).startsWith('Reference extraction is not a verification'));
  const translatedNotice=[
    text(notice),
    'El registro de referencias no acredita todas las afirmaciones ni concede autorización de uso. Los PDF compuestos solo por imágenes requieren una revisión aparte. Antes de utilizar las cifras, comprueba la fecha y las fuentes originales.',
    'A identificação das referências não comprova todas as afirmações nem concede autorização de uso. PDFs que contêm apenas imagens exigem uma análise à parte. Confira a data e as fontes originais antes de utilizar os números.',
    '提取参考资料并不等于核实每项说法或取得版权许可。纯图像 PDF 需另行复核。使用数据前，请核对日期和原始来源。',
    '擷取參考資料並不等於核實每項說法或取得著作權授權。純影像 PDF 需另行查核。使用數據前，請核對日期與原始來源。'
  ][locales.indexOf(locale)];
  const rows=register.map(row=>{
    // The language of a document is part of its identity, so its title stays in that language.
    const title=row.lang==='ja'?translate(row.title,locale):row.title;
    const file=realFile(row.file);
    const allowed=row.withheld && notices.has(row.replacement);
    const href=allowed?'/'+locale+row.replacement:(file?encodeURI(file):null);
    const link=href?'<p><a href="'+esc(href)+'">'+(allowed?esc(label('unavailable',locale)):'PDF')+'</a></p>':'';
    return '<details data-keywords="'+esc(row.file)+'"><summary>'+esc(title)+' ('+esc(row.lang)+')</summary><p>'+esc(translate(row.status,locale))+'</p>'+link+'<p>SHA-256: '+esc(row.sha256)+'</p></details>';
  });
  return ()=>{
    if(notice)content(notice,translatedNotice);
    content(byId(doc,'source-items'),rows.join('\n'));
  };
}
export function prepareReferencePage(doc,route,locale,{translate,write}) {
  if(['/pdf-library','/glossary','/sources'].includes(route)){
    const head=find(doc,n=>n.tagName==='head');
    const style=parseFragment('<style>#grid [hidden],#entries [hidden],#source-items [hidden]{display:none!important}</style>').childNodes[0];
    style.parentNode=head;
    head.childNodes.push(style);
  }
  if(route==='/pdf-library')return setupLibrary(doc,locale,translate,write);
  if(route==='/glossary')setupGlossary(doc,locale);
  if(route==='/sources')return setupSources(doc,locale,translate);
}

// The Japanese register normally enhances itself with search and source notes.
// Keep its local document list available when JS or the JSON request fails.
// Do not expose sourceUrls, withheld files or third-party destinations here.
export function withJapaneseRegister(html) {
  const marker='<div id="source-items"></div>';
  if(html.split(marker).length!==2)throw Error('Expected one source register');
  const rows=register.map(row=>{
    const path=row.withheld ? (notices.has(row.replacement) ? row.replacement : null) : realFile(row.file);
    const target=path ? '<p><a href="'+esc(encodeURI(path))+'">'+(row.withheld?'公開見合わせの案内':'PDF')+'</a></p>' : '';
    return '<details data-keywords="'+esc(row.withheld?'':row.file)+'"><summary>'+esc(row.title)+' ('+esc(row.lang)+')</summary><p>'+esc(row.status)+'</p>'+target+'</details>';
  });
  return html.replace(marker,()=>'<div id="source-items"><!--register:start-->'+rows.join('\n')+'<!--register:end--></div>');
}

export function withoutJapaneseRegister(html) {
  return html.replace(/<!--register:start-->[\s\S]*?<!--register:end-->/,'');
}
