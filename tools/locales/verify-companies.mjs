import {createHash} from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {companies,checkNames,protectNames,checkCompanyText} from './company-names.mjs';

// Pin the original article links (including Japanese ads) and financial
// table cells to main a91c5d5, plus the three reviewed Korean editions.
// Review both lists before accepting a future change. No URLs in fixtures.
const baseline=JSON.parse(fs.readFileSync(new URL('company-baseline.json',import.meta.url)));
const digest=items=>createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0,24);
const articles={
  'gmo-cyberattack-2026':['9449','4784'],
  'gmo-stock-recovery-data-breach':['4784','9449'],
  'gmo-internet-4784-valuation-2026-nov':['4784'],
  'gmo-payment-gateway-3769-valuation-2026-nov':['3769']
};
const text=node=>node.nodeName==='#text'?node.value:(node.childNodes||[]).map(text).join('');
export function verifyCompanies({paths,entries,read,attr,canonical,alternates,origin,locales}){
  const langs=['ja',...locales,'ko'];
  const url=(lang,slug)=>(lang==='ja'?'':'/'+lang)+'/'+slug;
  for(const lang of langs){
    const home=entries(read(url(lang,'')));
    const directory=lang==='ko'?home:entries(read(url(lang,'site-map')));
    for(const [slug,codes] of Object.entries(articles)){
      const route=url(lang,slug);
      assert(paths.has(route),route+' missing in sitemap');
      const nodes=entries(read(route));
      const tag=t=>nodes.filter(n=>n.tagName===t);
      const meta=k=>attr(tag('meta').find(n=>[attr(n,'name'),attr(n,'property')].includes(k))||{},'content');
      const label=tag('h1').map(text);
      const description=meta('description');
      assert.deepEqual(canonical(nodes),[origin+route]);
      assert.equal(attr(nodes[0],'lang'),lang,route);
      for(const other of langs)assert.equal(alternates(nodes).get(other),origin+url(other,slug),route);
      assert.equal(label.length,1,route);
      const main=text(tag('main')[0]).normalize('NFKC');
      // Pin the new internal entry separately. Every original link, including
      // the translated header, still has to match the unmodified digest.
      const fallback=tag('a').filter(n=>attr(n,'class')==='td-support-link');
      assert.deepEqual(fallback.map(n=>attr(n,'href')),
        lang==='ja'||lang==='ko'?['/#todoroki-support']:[],route+' support link');
      const links=tag('a').filter(n=>!fallback.includes(n)).map(n=>attr(n,'href')).filter(Boolean);
      // All 28 company pages append one internal policy destination.
      // Check it exactly, preserving the original link digest and order.
      assert.equal(links.pop(),url(lang==='ko'?'ja':lang,'privacy'),route+' policy link');
      assert.equal(digest(links),baseline[slug].links[lang],route+' link destinations');
      const cells=nodes.filter(n=>['th','td'].includes(n.tagName))
        .map(n=>text(n).normalize('NFKC').match(/[+−-]?\d+(?:[.,]\d+)*%?/g)||[]);
      if(baseline[slug].tables[lang])assert.equal(digest(cells),baseline[slug].tables[lang],route+' financial table');
      const headings=[text(tag('title')[0]),label[0],description];
      for(const field of [...headings,main]){
        assert.match(field,/GMO/,route);
        checkCompanyText(field,lang);
      }
      for(const node of nodes){
        for(const a of node.attrs||[]){
          if(['alt','title','content','aria-label','data-share-title'].includes(a.name))checkCompanyText(a.value,lang);
        }
      }
      for(const code of codes){
        const company=companies.find(c=>c.code===code);
        const source=company.ja+'（'+code+'）';
        const name=lang==='ja'?company.ja:lang==='ko'&&main.includes(company.ko)?company.ko:company.en;
        assert(main.includes(name)&&main.includes(code),route+' '+source);
        if(codes.length===1){
          for(const field of headings)checkNames(protectNames(source),field,lang);
        }
      }
      if(codes.length===2 || lang==='ko'){
        assert.match(meta('og:title'),/GMO/);
        assert.match(meta('og:description'),/GMO/);
        assert.equal(meta('og:url'),origin+route);
        if(lang!=='ja')assert.notEqual(meta('og:locale'),'ja_JP');
      }
      if(slug.includes('recovery')){
        assert.equal(meta('og:title'),label[0]);
        assert.equal(meta('og:description'),description);
        assert.match(main,/25%/);
        assert.match(main,/1[,.]?200/);
        const schemas=tag('script').filter(n=>attr(n,'type')==='application/ld+json');
        if(lang!=='ko')assert.ok(schemas.length);
        for(const schema of schemas){
          const data=JSON.parse(text(schema));
          assert.equal(data.headline,label[0]);
          assert.equal(data.description,description);
          assert.equal(data.mainEntityOfPage,origin+route);
        }
      }
      if(slug.includes('4784'))assert.match(main,/393\s*[×x*]\s*15\s*[÷/]\s*20.{0,42}295/u,route);
      if(slug.includes('3769')){
        for(const n of [/23[.,]82/,/4[.,]92/,/8[.,]?404/,/5[.,]?292/])assert.match(main,n,route);
        assert.doesNotMatch(main,/FYFY/);
      }
      const catalog=directory.filter(n=>n.tagName==='a'&&attr(n,'href')===route);
      assert(catalog.some(a=>text(a).includes('GMO')),route+' missing in article search or Korean directory');
      if(lang!=='ja'){
        for(const a of tag('a'))assert(!/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(attr(a,'href')||''),route+' external link');
      }
    }
  }
  console.log('Verified GMO articles, metadata and discovery in 7 languages (28 pages).');
}
