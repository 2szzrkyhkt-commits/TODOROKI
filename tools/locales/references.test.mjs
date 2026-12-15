import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parse,serialize} from 'parse5';
import {prepareReferencePage,referenceHref} from './references.mjs';
import {withLocalizedHeader} from './header.mjs';

const root=new URL('../../',import.meta.url);
const read=file=>fs.readFileSync(new URL(file,root),'utf8');
const langs=['en','es','pt','zh-Hans','zh-Hant'];
const source=JSON.parse(read('assets/source-register.json'));
const docs=JSON.parse(read('tools/locales/pdf-editions.json'));
function checkReferenceHeader(html,locale,file) {
  const source=withLocalizedHeader(html,locale,file);
  const [head]=source.match(/<header\b[^>]*>[\s\S]*?<\/header>/g)||[];
  const [main]=source.match(/<main\b[^>]*>[\s\S]*?<\/main>/g)||[];
  assert.ok(head.includes('data-localized-header'));
  assert.equal([...head.matchAll(/<select data-todoroki-language/g)].length,1);
  for(const id of ['home','back']){
    assert.equal([...source.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
    assert.ok(main.includes('id="'+id+'"'));
  }
  assert.equal([...source.matchAll(/src="\/assets\/language-picker\.js"/g)].length,1);
  return main;
}
for(const lang of langs){
  test(lang+' PDF library, reading editions, glossary and register',()=>{
    const generated=new Map();
    const context={translate:t=>t,write:(path,value)=>generated.set(path,value)};
    function prepare(route) {
      const tree=parse(read(route.slice(1)+'.html'));
      const finish=prepareReferencePage(tree,route,lang,context);
      finish?.();
      return serialize(tree);
    }
    const library=prepare('/pdf-library');
    assert.equal([...library.matchAll(/data-filter=/g)].length,79);
    for(const item of docs){
      const target=lang+'/pdf-readings/'+item.slug+'/index.html';
      assert.ok(library.includes('/'+lang+'/pdf-readings/'+item.slug+'/'));
      const html=generated.get(target);
      assert.ok(checkReferenceHeader(html,lang,target).includes('id="print-reading"'));
      assert.equal([...html.matchAll(/<section id="page-/g)].length,item.pages.length);
      assert.ok(html.includes('data-localized-content'));
      assert.ok(html.includes('rel="alternate" hreflang="ja"'));
      assert.ok(html.includes('rel="alternate" hreflang="x-default"'));
      assert.ok(html.includes('id="print-reading"'));
      assert.ok(html.includes('src="/assets/reference-reading.js"'));
      assert.ok(!/<a[^>]*href="(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(html));
      assert.ok(html.includes(encodeURIComponent(item.file)));
    }
    assert.equal([...generated.keys()].filter(p=>p.includes('/pdf-readings/')).length,28);
    assert.equal([...library.matchAll(new RegExp('href="/'+lang+'/pdf-viewer\\.html\\?', 'g'))].length,51);
    assert.ok(generated.get(lang+'/pdf-viewer.html').includes('noindex,follow'));
    const viewer=checkReferenceHeader(generated.get(lang+'/pdf-viewer.html'),lang,lang+'/pdf-viewer.html');
    for(const id of ['document','direct','download','article','pdf-source-link'])assert.ok(viewer.includes('id="'+id+'"'));
    assert.equal(referenceHref('/pdf-viewer.html?'+new URLSearchParams({file:'/pdf/'+docs[0].file}),lang),'/'+lang+'/pdf-readings/'+docs[0].slug+'/');
    assert.equal(referenceHref('/pdf/'+encodeURIComponent(docs[0].file)+'#page=2',lang),'/'+lang+'/pdf-readings/'+docs[0].slug+'/#page-2');
    const composed='/pdf/'+encodeURIComponent('グローバル化_黒金PDF.pdf'.normalize('NFD'));
    assert.equal(referenceHref(composed,lang),'/pdf/'+lang+'/globalization.pdf');
    const glossary=prepare('/glossary');
    // Later editions include articles outside the original list.
    const original=[];
    function collect(n){
      if(n.tagName==='article')original.push(n);
      for(const child of n.childNodes||[])collect(child);
    }
    collect(parse(read('glossary.html')));
    const expectedIds=original.map(n=>n.attrs.find(a=>a.name==='id')?.value);
    assert.equal(original.length,324);
    assert.equal(new Set(expectedIds.filter(Boolean)).size,323);
    assert.ok(expectedIds.includes('term-stealth-marketing'));
    assert.equal([...glossary.matchAll(/class="entry"/g)].length,expectedIds.length);
    const tree=parse(glossary);
    function entriesContainer(n) {
      if(n.attrs?.some(a=>a.name==='id'&&a.value==='entries'))return n;
      for(const child of n.childNodes||[]){
        const found=entriesContainer(child);
        if(found)return found;
      }
    }
    const entries=entriesContainer(tree).childNodes.filter(n=>n.tagName==='article');
    assert.deepEqual(entries.map(n=>n.attrs.find(a=>a.name==='id')?.value),expectedIds);
    assert.ok(glossary.includes('id="term-expected-utility"'));
    const sources=prepare('/sources');
    assert.equal([...sources.matchAll(/<details data-keywords=/g)].length,source.pdfs.length);
    assert.ok(!sources.includes('sourceUrls'));
    for(const row of source.pdfs.filter(r=>r.withheld)){
      assert.equal(referenceHref(encodeURI(row.file),lang),'/'+lang+row.replacement);
      assert.ok(!sources.includes('href="'+encodeURI(row.file)+'"'));
      assert.ok(sources.includes('href="/'+lang+row.replacement+'"'));
    }
  });
}
