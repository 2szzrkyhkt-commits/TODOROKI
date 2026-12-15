import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {companies,protectNames,checkNames,loadDictionary} from './company-names.mjs';

const languages=['en','es','pt','zh-Hans','zh-Hant'];
const directory=fileURLToPath(new URL('dictionary/',import.meta.url));
const read=file=>JSON.parse(fs.readFileSync(path.join(directory,file),'utf8'));
const check=(source,target,lang='en')=>checkNames(protectNames(source),target,lang);

for(const lang of ['ja',...languages,'ko']){
  test(lang+' preserves the brand, issuer and ticker',()=>{
    for(const company of companies){
      const source=company.ja+'（'+company.code+'）';
      const name=company[lang]||company.en;
      check(source,name+' ('+company.code+')',lang);
      assert.throws(()=>check(source,name+' (0000)',lang),/Ticker/);
      assert.throws(()=>check(source,'GMO ('+company.code+')',lang),/missing/);
      assert.throws(()=>check(source,name,lang),/stock codes/);
      if(lang==='ko')check(source,company.en+' ('+company.code+')',lang);
    }
  });
}
test('reject wrong names, scientific expansions, translation gaps and injected links',()=>{
  for(const word of ['OGM','OGMs','OMG','GMOs','transgênicos','transgénicos','转基因','基因改造','遺伝子組み換え','유전자 변형','유전자조작','유전자 재조합','GMO互联网集团','GMOInternet Group','ＧＭＯ','GMOの事業','', 'GMO <a href="/new">link</a>']){
    assert.throws(()=>check('GMOの事業',word),undefined,word);
  }
});
test('identity cannot be inferred from the common prefix or the unordered ticker set',()=>{
  const source='GMOインターネットグループ（9449）とGMOインターネット（4784）';
  check(source,'4784 GMO Internet and 9449 GMO Internet Group');
  for(const swapped of ['4784 GMO Internet Group and 9449 GMO Internet',
    'GMO Internet Group (ticker: 4784) and GMO Internet (9449)',
    'GMO Internet Group (9449) and GMO Internet Group (9449)']){
    assert.throws(()=>check(source,swapped));
  }
  assert.throws(()=>protectNames('GMOインターネット（9449）'),/Ticker/);
  check('GMOインターネットの決算','GMO Internet 2026 earnings');
  check('GMOインターネットの決算','GMO 인터넷 2026년 실적','ko');
});
test('legitimate scientific usage remains translatable',()=>{
  for(const key of ['遺伝子組み換え食品（GMO）','非GMO作物','GMOの米国大豆への影響','遺伝子組換えに関する研究']){
    assert.equal(protectNames(key),null);
    check(key,'OGM, transgênicos, 转基因, 基因改造, 유전자 변형');
  }
});
test('all dictionary layers agree with the reviewed recovery translations',()=>{
  const merged=loadDictionary(directory,languages);
  const recovery=read('gmo-recovery-20261213.json');
  for(const [key,row] of Object.entries(recovery))assert.deepEqual(merged[key],row,key);
  assert.ok(Object.keys(recovery).length>=60);
  assert.match(merged['GMOの株価は戻る？情報漏洩後の回復を左右する3つの条件'][0],/GMO’s share price/);
});
test('sorted overrides, duplicate definitions and masked errors',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'names-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const save=(file,row)=>fs.writeFileSync(path.join(dir,file),typeof row==='string'?row:JSON.stringify(row));
  const load=()=>loadDictionary(dir,languages);
  const key='GMOの株価',row=languages.map(()=>'GMO');
  save('article.json',{[key]:row,一般:2});
  save('02.json',{[key]:row,一般:1});
  assert.equal(load().一般,2);
  save('02.json',{[key]:[...row.slice(0,4),'基因改造']});
  assert.throws(load,/mistranslation/);
  save('02.json',{[key]:row.slice(1)});
  assert.throws(load,/incomplete/);
  save('02.json',{[key]:row.map(v=>v+' shares')});
  assert.throws(load,/conflicting/);
  save('02.json','{"GMOの株価":[],"GMOの株価":'+JSON.stringify(row)+'}');
  assert.throws(load,/duplicate/);
});
test('standalone tickers stay associated even without an issuer in the source',()=>{
  for(const id of ['9449','4784','3769']){
    const source='証券コード '+id;
    check(source,'Ticker '+id);
    assert.throws(()=>check(source,'Ticker 0000'),/stock codes changed/);
    assert.throws(()=>check(source,'No code'),/stock codes changed/);
  }
  assert.equal(protectNames('137691'),null);
});

test('code-only references accept normalization, preserve multiplicity and reject unrelated issuers',()=>{
  const source='（４７８４）';
  for (const lang of ['ja',...languages,'ko']){
    check(source,'4784',lang);
    check('4784','４７８４',lang);
    assert.throws(()=>check(source,'3769',lang),/stock codes changed/);
    assert.throws(()=>check('4784 / 4784','4784',lang),/stock codes changed/);
    assert.throws(()=>check('4784','4784 / 4784',lang),/stock codes changed/);
  }
  check(source,'GMO Internet (4784)');
  assert.throws(()=>check(source,'GMO Payment Gateway (3769)'),/unexpected company/);
  for (const number of ['137691','19449','47840']) assert.equal(protectNames(number),null);
});
