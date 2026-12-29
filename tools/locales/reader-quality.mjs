import { reviewPage } from '../behavior/site.mjs';
import {reviewedRoute,applyReviewedText} from './reviewed-text.mjs';
import {parse} from 'parse5';

const labels = new Map(Object.entries({
  ja:'プライバシーポリシー', en:'Privacy Policy', es:'Política de privacidad',
  pt:'Política de privacidade', 'zh-Hans':'隐私政策', 'zh-Hant':'隱私權政策',
  ko:'개인정보 처리방침 (일본어)'
}));
const bad = [
  /\uFFFD|ZX\s*\d|\d\s*ZX|ApproxZX|1 (?:Billions|Billones|Bilhões) 923|923 ø/,
  /Jenson (?:Juan|Huan)|Jensun[ -]Huan|NVIDIA Juan|華航重返執行長|淮安-華安|詹森·[胡黃]|Decand/,
  /販毒集團|众议院和众议院|the cost of lending money|costo de prestar dinero|custo de emprestar dinheiro|借錢的成本,也是借貸成本的成本|借钱的成本,是借钱的成本/
];

// Check source-specific examples at lookup, before interpolation into markup.
export function checkTranslation(key,value,lang){
  const fail=what=>{throw Error(lang+' '+what+': '+key.slice(0,55));};
  const cn=lang.startsWith('zh-');
  const yen=cn?(lang==='zh-Hant'?'日圓':'日元'):'JPY';
  const amount=(s)=>value.includes(s) && !/\d/.test(value[value.indexOf(s)-1]??'');
  if(key.includes('コレット・クレス')&&!value.includes('Colette Kress'))fail('CFO');
  const money=n=>amount(cn?n+yen:lang==='en'?yen+' '+n:n+' '+yen);
  const western=lang==='pt'||lang==='es';
  const group=n=>western?n.replaceAll(',','.'):n;
  const decimal=n=>western?n.replace('.',','):n;
  if(key.includes('ジェンスン・フアン')||key.includes('NVIDIAフアン氏')||key.includes('NVIDIAのフアン氏')){
    const name=cn?(lang==='zh-Hant'?'黃仁勳':'黄仁勋'):'Jensen Huang';
    if(!value.includes(name))fail('founder');
  }
  if(key.includes('1億923万1,384株')){
    const shares={'zh-Hans':'股','zh-Hant':'股',en:' shares',es:' acciones',pt:' ações'}[lang];
    if(!amount(group('109,231,384')+shares)||!money(group('708,419,000,000'))||
       !money(group('6,485'))||!money(decimal('464.36'))||
       !value.includes(decimal('2.98')+(lang==='es'?' %':'%')))fail('shares or currency');
  }
  if(key.startsWith('3日目の初期ATR')){
    const digits=value.normalize('NFKC').match(/\d+(?:[.,]\d+)?/g);
    if(digits?.join('|')!=='3|80|30|50|3|'+decimal('53.33')+'|4|2|20|3'||
       !value.includes(cn?'53.33'+yen:'JPY '+decimal('53.33')))fail('ATR');
  }
  if(key.startsWith('陰線で実体2円')&&
    (value.match(/\d+/g)?.join('|')!=='2|8|3|13|108|95'||!value.includes(({es:'yenes',pt:'ienes'})[lang]??yen)))fail('candle');
}

export function readerPage(route,source) {
  const prefix=route.split('/')[1];
  const lang=labels.has(prefix)?prefix:'ja';
  const policy=lang==='ja'||lang==='ko'?'ja':lang;
  const href=(policy==='ja'?'':'/'+policy)+'/privacy';
  const text=[];
  let linked=false;
  function walk(el){
    if(['script','style','template'].includes(el.tagName))return;
    if(el.nodeName==='#text'){
      if(/\b(JPY|USD|EUR)\s+\1\b/.test(el.value))throw Error(route+' duplicate currency');
      text.push(el.value);
    }
    const attr=k=>el.attrs?.find(a=>a.name===k)?.value;
    if(el.tagName==='a'&&[href,'https://todoroki-gold.com'+href].includes(attr('href')))linked=true;
    if(el.tagName==='meta'&&/description|title/.test(attr('property')||attr('name')))text.push(attr('content'));
    el.childNodes?.forEach(walk);
  }
  const reviewed=reviewedRoute(route);
  const doc=parse(source,{sourceCodeLocationInfo:reviewed});
  walk(doc);
  if(reviewed)source=applyReviewedText(doc,source);
  reviewPage(route, reviewed ? parse(source) : doc);
  const visible=text.join(' ').normalize('NFKC');
  for(const rule of bad){
    const hit=visible.match(rule);
    if(hit)throw Error(route+' translation defect: '+hit[0]);
  }
  if(route.endsWith('/atr-basics')&&!['ja','ko'].includes(lang)&&
    !(/42[,.]22日[元圓]|JPY 42[,.]22/.test(visible)))throw Error(route+' ATR day 4');
  if(linked)return source;
  const index=source.lastIndexOf('</body>');
  if(index<0)throw Error(route+' no body end');
  const markup='<p data-reader-policy style="text-align:center;margin:1rem;padding:.75rem 0 4rem;font-size:1rem"><a style="color:inherit;text-decoration:underline" href="'+href+'" hreflang="'+policy+'">'+labels.get(lang)+'</a></p>';
  return source.slice(0,index)+markup+source.slice(index);
}
