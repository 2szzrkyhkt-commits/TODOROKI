// Whole-sentence dictionary keys must stay intact. Capture protected entities
// before lookup and require their counterparts in the chosen translation.
import fs from 'node:fs';
import path from 'node:path';
import {parseExpressionAt} from 'acorn';

export const companies = [
  {code:'9449', ja:'GMOインターネットグループ', en:'GMO Internet Group', ko:'GMO 인터넷 그룹'},
  {code:'4784', ja:'GMOインターネット', en:'GMO Internet', ko:'GMO 인터넷'},
  {code:'3769', ja:'GMOペイメントゲートウェイ', en:'GMO Payment Gateway', ko:'GMO 페이먼트 게이트웨이'}
];
const forms = companies.flatMap(company=>['ja','en','ko'].map(lang=>({
  company, lang, name:company[lang]
}))).sort((a,b)=>b.name.length-a.name.length);
// Full names come from the registry. A short brand can also stand alone.
const escapeRegex=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const brand=new RegExp('(?<![a-zA-Z])(?:'+[...forms.map(f=>f.name),'GMO'].map(escapeRegex).join('|')+')(?![a-zA-Z])','g');
const stockCodes=new RegExp('(?<![0-9])(?:'+companies.map(c=>c.code).join('|')+')(?![0-9])','g');
const biology=/遺伝子(?:組[み換替えか]+|改変|操作)|組換え(?:食品|作物)|農作物|食品|農業|大豆|トウモロコシ|作物|非GMO|GMO(?:食品|作物|大豆|トウモロコシ)|\b(?:non-GMO|genetically modified)\b/i;
const commercial=/株価|銘柄|会社|決算|売上|事業|企業|利益|サービス|サイバー|不正アクセス/;
const malformedBrand=/(?:ＧＭＯ|GMO\s*(?:互联(?:网|網)|互聯網|網際網路|支付[网網閘]|網路集團)|GMO(?:Internet|Payment)|GMO Internet(?: Group)? Holdings)/iu;
const wrong=/(?<![a-z])(?:OGMs?|OMGs?|GMOs)(?![a-z])|transg[êé]nic[oa]s?|gen[ée]tica(?:lly|mente)\s+modifi|genetically\s+(?:modified|engineered)|[转轉]基因|基因(?:改造|改良|修饰|修飾|重組|重组)|遺伝子(?:組|改変|操作)|유전자\s*(?:변형|조작|재조합|변환)/iu;

function entities(text) {
  // Longest match first, so the holding company cannot satisfy a 4784 check.
  return Array.from(text.matchAll(brand),m=>{
    const form=forms.find(f=>f.name===m[0]);
    if(!form)return {name:'GMO'};
    const suffix=text.slice(m.index+form.name.length);
    const before=text.slice(0,m.index);
    const after=suffix.match(/^(?:株式会社| Inc\.?| Co\., Ltd\.)?\s*\(?\s*(?:(?:証券コード|证券代码|證券代碼|종목\s*코드|ticker|stock code|code)\s*:?\s*)?(\d{4})(?!\d)/i)?.[1];
    const prior=before.match(/(?:^|[^\d])(\d{4})\s*\)?\s*[-:–]?\s*$/)?.[1];
    for(const code of [after,prior]){
      if(code && !/^20\d\d$/.test(code) && code!==form.company.code)
        throw Error('Ticker mismatch: '+form.name+' '+code);
    }
    return form;
  });
}

export function protectNames(source) {
  const key=source.normalize('NFKC');
  const names=entities(key);
  const codes=key.match(stockCodes)??[];
  if(!names.length && !codes.length)return null;
  if(biology.test(key) && !commercial.test(key) && !codes.length && !names.some(n=>n.company))return null;
  return {source,names,codes};
}

export function checkNames(rule, value, lang) {
  if(!rule)return;
  const fail=reason=>{throw Error(lang+' '+reason+' for '+rule.source.slice(0,75));};
  if(typeof value!=='string'||!value.trim())fail('missing translation');
  const text=value.normalize('NFKC');
  if(malformedBrand.test(value)||(!biology.test(rule.source)&&wrong.test(text)))fail('GMO mistranslation');
  if(lang!=='ja'&&/[ぁ-んァ-ヶ]/u.test(text))fail('untranslated Japanese');
  if(/https?:\/\/|<\s*a\b/i.test(text)&&!(/https?:\/\/|<\s*a\b/i.test(rule.source)))fail('unexpected link');
  const found=entities(text);
  for(const form of found){
    if(form.company && form.lang!==(lang==='ja'?'ja':'en') && !(lang==='ko'&&form.lang==='ko'))
      fail('unexpected name '+form.name);
  }
  for(const expected of rule.names){
    const index=found.findIndex(f=>expected.company ? f.company===expected.company : f.name.startsWith(expected.name));
    if(index<0)fail('missing '+expected.name);
    found.splice(index,1);
  }
  // A source may mention the provider by code alone. A translation can
  // expand that reference, but may not invent an unrelated company.
  if(found.some(f=>f.company&&!rule.codes.includes(f.company.code)))fail('unexpected company');
  const codes=text.match(stockCodes)??[];
  if([...rule.codes].sort().join()!==codes.sort().join())fail('stock codes changed');
}

export function loadDictionary(directory,locales) {
  const result=Object.create(null);
  for(const file of fs.readdirSync(directory).filter(f=>f.endsWith('.json')).sort()){
    const raw=fs.readFileSync(path.join(directory,file),'utf8');
    const data=JSON.parse(raw);
    // JSON.parse silently discards earlier entries inside a single file.
    const props=parseExpressionAt(raw,0,{ecmaVersion:'latest'}).properties;
    const seen=new Set();
    for(const {key:{value:key}} of props){
      const rule=protectNames(key);
      if(!rule)continue;
      if(seen.has(key))throw Error(file+' duplicate company key '+key);
      seen.add(key);
      const row=data[key];
      if(!Array.isArray(row)||row.length!==locales.length)throw Error(file+' incomplete company row '+key);
      for(const [i,lang] of locales.entries())checkNames(rule,row[i],lang);
      if(Object.hasOwn(result,key)&&row.some((v,i)=>v!==result[key][i]))
        throw Error(file+' conflicting company translation '+key);
    }
    Object.assign(result,data);
  }
  return result;
}

// Only use on company article fields, never as a global scientific-term ban.
export function checkCompanyText(value,lang){
  if(malformedBrand.test(value)||wrong.test(value))throw Error('GMO mistranslation in '+lang+' output: '+value.slice(0,90));
  if(lang!=='ja' && /[ぁ-んァ-ヶ]/u.test(value))throw Error('Japanese in '+lang+' output: '+value.match(/.{0,10}[ぁ-んァ-ヶ].{0,10}/u)[0]);
  entities(value.normalize('NFKC'));
}
