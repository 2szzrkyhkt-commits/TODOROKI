import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {readerPage,checkTranslation} from './reader-quality.mjs';
const data=JSON.parse(fs.readFileSync(new URL('./dictionary/reader-review-20261220.json',import.meta.url)));
const languages=['en','es','pt','zh-Hans','zh-Hant'];
test('reviewed translations pass in all five languages',()=>{
  for(const [key,row] of Object.entries(data)){
    assert.equal(row.length,5);
    row.forEach((value,i)=>checkTranslation(key,value,languages[i]));
  }
});
test('reject changes in digits, units and names',()=>{
  assert.throws(()=>readerPage('/en/test','<body>JPY JPY 300</body>'),/duplicate currency/);
  for(const [keyPart,from,to] of [
    ['1億923万','109,231,384','1109,231,384'],['1億923万','shares','yen'],
    ['1億923万','JPY 6,485','USD 6,485'],['初期ATR','53.33','533.3'],
    ['コレット・クレス','Colette Kress','Collette Cress'],['陰線で実体','108','180'],['ジェンスン・フアン','Jensen Huang','J. Hong']
  ]){
    const key=Object.keys(data).find(k=>k.includes(keyPart));
    assert.throws(()=>checkTranslation(key,data[key][0].replace(from,to),'en'));
  }
});
test('article, title and description checks',()=>{
  for(const s of ['ZX 90105104 ZX','90100ZX','�','販毒集團','Jenson Juan','Decand','众议院和众议院','the cost of lending money']){
    for(const snippet of ['<title>'+s+'</title>','<meta name="description" content="'+s+'">','<a>'+s+'</a>'])
      assert.throws(()=>readerPage('/en/test','<html>'+snippet+'<body></body></html>'),/translation defect/);
  }
});
test('only one policy link, localized or Japanese fallback',()=>{
  for(const lang of ['ja',...languages,'ko']){
    const route=lang==='ja'?'/':'/'+lang+'/';
    const source='<body><script>const untouched="ZX123";</script></body>';
    const output=readerPage(route,source);
    assert.equal(readerPage(route,output),output);
    assert.ok(output.includes('href="'+(lang==='ko'?'/':route)+'privacy"'));
    assert.equal(output.replace(/<p data-reader-policy.*<\/p>/,''),source);
  }
});
