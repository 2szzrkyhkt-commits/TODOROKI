// Insert only a local link to the published Japanese support control.
// Use offsets to leave the page's original HTML, scripts and form contents intact.
import {parse} from 'parse5';
const attr=(el,key)=>el.attrs?.find(a=>a.name===key)?.value;
const has=(el,name)=>(attr(el,'class')||'').split(/\s+/).includes(name);
function* elements(parent) {
  for(const node of parent.childNodes||[]) {
    if(!node.tagName)continue;
    yield node;
    yield* elements(node);
  }
}
export function supportEntry(html,file) {
  const all=[...elements(parse(html,{sourceCodeLocationInfo:true,scriptingEnabled:false}))];
  const isLink=n=>n.tagName==='a' && (has(n,'ofuse-header-button') || has(n,'article-ofuse-link') ||
    has(n,'header-support') || has(n,'td-support-link'));
  if(all.some(isLink))return html;
  const ko=file.startsWith('ko/');
  const text=ko?'TODOROKI 응원하기':'とどろきを応援する';
  const title=ko?'일본어 홈페이지의 OFUSE 버튼으로 이동':'トップページのOFUSEボタンへ移動';
  const anchor='<a class="td-support-link" href="/#todoroki-support" hreflang="ja" title="'+title+'">'+text+'</a>';
  // Keep a static entry even when the page has no JS, or its header is rebuilt.
  // Consent-only pages do not run the interactive header initializer.
  const stable=!all.some(n=>n.tagName==='script' && (
    (attr(n,'src')||'').split('?')[0]==='/assets/site-header.js' ||
    ((attr(n,'src')||'').split('?')[0]==='/assets/privacy-controls.js' && attr(n,'data-todoroki-consent-only')===undefined)
  ));
  const top=all.find(n=>n.tagName==='header'&&has(n,'site-header'));
  const row=stable && top && [...elements(top)].find(n=>has(n,'brand-row'));
  const before=row && row.childNodes.find(n=>has(n,'todoroki-language-picker'));
  const body=all.find(n=>n.tagName==='body');
  const footer=body?.childNodes.find(n=>n.tagName==='footer');
  const slot=before?.sourceCodeLocation?.startOffset ?? row?.sourceCodeLocation?.endTag?.startOffset;
  const at=slot ?? footer?.sourceCodeLocation?.startOffset ?? body?.sourceCodeLocation?.endTag?.startOffset ?? html.length;
  const markup='<div class="'+(slot==null?'td-support-fallback':'todoroki-support')+'" data-td-support-fallback>'+anchor+'</div>';
  const output=html.slice(0,at)+markup+html.slice(at);
  if(all.some(n=>n.tagName==='link'&&(attr(n,'href')||'').split('?')[0]==='/assets/site-header.css'))return output;
  return output.replace(/<\/head>/i,'<link rel="stylesheet" href="/assets/support-button.css"></head>');
}
