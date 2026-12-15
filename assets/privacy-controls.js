(()=>{'use strict';
 const consentOnly=document.currentScript?.hasAttribute?.('data-todoroki-consent-only')===true;
 const copy={
  "ja":{
   open:"広告・解析の設定",
   title:"広告・アクセス解析の設定",
   description:"選択するまで任意のタグは読み込みません。拒否しても記事・PDFは閲覧できます。",
   analytics:"アクセス解析を許可",
   advertising:"広告タグ・広告画像を許可",
   dataUse:"送信先・送信内容・利用目的",
   reject:"両方拒否",
   save:"選択を保存",
   close:"閉じる",
   openLabel:"広告・解析の設定を開く（未選択では任意タグは無効）",
   optional:"広告・解析の設定（任意）",
   readOnly:"このページでは広告・解析を読み込みません。このページで選択は変更できません。",
   blocked:"この地域・プライバシー設定・ページでは任意タグを配信しません。",
   adFree:"このページでは任意の広告タグ・広告画像を読み込みません。記事内のPRリンクは表示される場合があります。",
   advertiser:"広告主のサイトを見る"
  },
  "en":{
   open:"Privacy choices",
   title:"Advertising and analytics",
   description:"Optional tags are off until you choose. Rejecting them does not prevent reading articles or PDFs.",
   analytics:"Allow usage analytics",
   advertising:"Allow advertising tags and banner images",
   dataUse:"Recipients, purposes and data use",
   reject:"Reject both",
   save:"Save choices",
   close:"Close",
   openLabel:"Open privacy choices (optional analytics and ads are off)",
   optional:"Privacy choices · optional",
   readOnly:"This page does not load advertising or analytics. Your choices remain unchanged.",
   blocked:"Optional tags are disabled for this region, privacy signal or page.",
   adFree:"This page does not load advertising.",
   advertiser:"Visit advertiser"
  },
  "es":{
   open:"Preferencias de privacidad",
   title:"Publicidad y analítica de uso",
   description:"Las etiquetas opcionales permanecen desactivadas hasta que elijas. Aunque las rechaces, podrás leer los artículos y los PDF.",
   analytics:"Permitir el análisis de uso",
   advertising:"Permitir etiquetas e imágenes publicitarias",
   dataUse:"Destinatarios, datos enviados y fines de uso",
   reject:"Rechazar ambas opciones",
   save:"Guardar preferencias",
   close:"Cerrar",
   openLabel:"Abrir las preferencias de privacidad (la analítica y la publicidad opcionales están desactivadas)",
   optional:"Preferencias de privacidad (opcional)",
   readOnly:"Esta página no carga publicidad ni analítica. Tus preferencias se mantienen.",
   blocked:"Las etiquetas opcionales están desactivadas por la región, la señal de privacidad o el tipo de página.",
   adFree:"Esta página no carga publicidad.",
   advertiser:"Visitar el sitio del anunciante"
  },
  "pt":{
   open:"Preferências de privacidade",
   title:"Publicidade e análise de uso",
   description:"As tags opcionais ficam desativadas até você escolher. Mesmo que as recuse, você poderá ler os artigos e PDFs.",
   analytics:"Permitir a análise de uso",
   advertising:"Permitir tags e imagens de publicidade",
   dataUse:"Destinatários, dados enviados e finalidades de uso",
   reject:"Recusar as duas opções",
   save:"Salvar preferências",
   close:"Fechar",
   openLabel:"Abrir preferências de privacidade (a análise e a publicidade opcionais estão desativadas)",
   optional:"Preferências de privacidade (opcional)",
   readOnly:"Esta página não carrega publicidade nem análise de uso. Suas preferências são mantidas.",
   blocked:"As tags opcionais estão desativadas devido à região, à preferência de privacidade ou ao tipo de página.",
   adFree:"Esta página não carrega publicidade.",
   advertiser:"Visitar o site do anunciante"
  },
  "zh-Hans":{
   open:"隐私设置",
   title:"广告和访问统计设置",
   description:"在你作出选择前，网站不会加载可选标签。即使拒绝，也可以阅读文章和 PDF。",
   analytics:"允许收集访问统计数据",
   advertising:"允许广告标签和广告图片",
   dataUse:"数据接收方、发送内容和使用目的",
   reject:"全部拒绝",
   save:"保存选择",
   close:"关闭",
   openLabel:"打开隐私设置（可选的访问统计和广告已关闭）",
   optional:"隐私设置（可选）",
   readOnly:"本页不会加载广告或访问统计服务。你在此页无法更改已保存的选择。",
   blocked:"由于所在地区、隐私信号或页面设置，本页已停用可选标签。",
   adFree:"本页不会加载广告。",
   advertiser:"访问广告主网站"
  },
  "ko":{
   open:"개인정보 설정",
   title:"광고 및 방문 통계 설정",
   description:"선택하기 전에는 선택 사항인 태그를 불러오지 않습니다. 거부해도 기사와 PDF를 볼 수 있습니다.",
   analytics:"방문 통계 수집 허용",
   advertising:"광고 태그 및 이미지 허용",
   dataUse:"데이터 수신처, 전송 항목 및 이용 목적(일본어)",
   reject:"모두 거부",
   save:"선택 저장",
   close:"닫기",
   openLabel:"개인정보 설정 열기(선택적 방문 통계 및 광고 꺼짐)",
   optional:"개인정보 설정(선택 사항)",
   readOnly:"이 페이지에서는 광고와 방문 통계 서비스를 불러오지 않으며 저장된 설정을 변경할 수 없습니다.",
   blocked:"지역, 개인정보 보호 신호 또는 페이지 설정에 따라 선택 태그가 꺼져 있습니다.",
   adFree:"이 페이지에서는 광고를 불러오지 않습니다.",
   advertiser:"광고주 사이트 방문"
  },
  "zh-Hant":{
   open:"隱私設定",
   title:"廣告與瀏覽統計設定",
   description:"在你選擇之前，網站不會載入選用標籤。即使拒絕，也可以閱讀文章和 PDF。",
   analytics:"允許收集瀏覽統計資料",
   advertising:"允許廣告標籤和廣告圖片",
   dataUse:"資料接收方、傳送內容與使用目的",
   reject:"全部拒絕",
   save:"儲存選擇",
   close:"關閉",
   openLabel:"開啟隱私設定（選用的瀏覽統計和廣告已關閉）",
   optional:"隱私設定（選用）",
   readOnly:"本頁不會載入廣告或瀏覽統計服務。你無法在此頁變更已儲存的選擇。",
   blocked:"因所在地區、隱私訊號或頁面設定，本頁已停用選用標籤。",
   adFree:"本頁不會載入廣告。",
   advertiser:"造訪廣告主網站"
  }
 };
 const declaredLocale=document.documentElement.lang || 'ja';
 const prefix=location.pathname.match(/^\/(en|es|pt|zh-Hans|zh-Hant|ko)(?=\/|$)/i)?.[1];
 const locale=Object.keys(copy).find(lang=>lang.toLowerCase()===(prefix||declaredLocale).toLowerCase()) || 'ja';
 const labels=copy[locale];
 const localized=!!prefix || locale!=='ja' || document.documentElement.hasAttribute?.('data-localized-content')===true;
 const path=prefix ? location.pathname.slice(prefix.length+1) : location.pathname;
 const dataUsePath=(localized && locale!=='ja' && locale!=='ko' ? '/'+locale : '')+'/data-use';
 const key='todoroki_privacy_v1',sensitive=/^\/(?:login|privacy|contact|data-use)(?:\.html)?\/?$/.test(path);let region={optionalAllowed:false},prefs={analytics:false,ads:false},initial=true,ready=false,activated=false;
 try{const p=JSON.parse(localStorage.getItem(key));if(p&&p.version===1&&Number.isFinite(p.time)&&p.time<=Date.now()&&Date.now()-p.time<15552000000){prefs={analytics:p.analytics===true,ads:p.ads===true};initial=false}}catch{}
 function script(src){const s=document.createElement('script');s.async=true;s.src=src;s.crossOrigin='anonymous';document.head.append(s)}
 // Keep existing consent, regional and GPC gates. A new page is never
 // eligible just because it shares this script with an editorial page.
 const narrative=new Set([
  '/accounting-postulates','/us-pce-october-2026',
  '/company-data-leak-prevention','/ceo-profiles-by-industry'
 ]);
 const articlePath=path.replace(/\/$/,'').replace(/\.html$/,'') || '/';
 const banners=document.querySelectorAll('a[href*="trafficgate.net"] img[data-consent-src]');
 const publicJapanese=!consentOnly&&!localized&&!sensitive&&declaredLocale==='ja';
 const allowAuto=publicJapanese&&narrative.has(articlePath)&&!banners.length&&
  // Dates, categories and related links alone must never qualify.
  ['main h1','main p[data-reader-intro]','main p[data-reader-body]'].every(selector=>{
   const node=document.querySelector(selector);
   return !!node?.textContent.trim()&&!node.closest('[hidden],[aria-hidden="true"]');
  })&&
  !document.querySelector('main :is(input,textarea,button,select,form,table,canvas,iframe,video,[role="button"]), a[rel~="sponsored"], [data-consent-src]');
 const allowBanner=publicJapanese&&banners.length===1&&
  !document.querySelector('main :is(input,textarea,form,canvas,iframe)')&&/^\/[a-z0-9-]*$/.test(articlePath)&&
  !/^\/(?:admin|private|dashboard|manage|internal|account|tools?|calculators?|simulator|equity|us-equity|premium|login|contact|privacy|data-use|break-even|compound-interest)(?:-|$)/.test(articlePath);
 const measure=publicJapanese&&['/behavioral-economics','/selling-at-a-loss'].includes(articlePath)
  ? document.querySelector('aside template[data-ad-measurement]') : null;
 const noAds=!allowAuto&&!allowBanner&&!measure;

 // The wrapper reserves the creative's footprint. Only the actual text or
 // image is a link. Never stretch the clickable area across empty space.
 function prepareBanner(img){
  const link=img.closest('a');
  const slot=document.createElement('div');
  slot.className='td-banner';
  slot.style.cssText='position:relative;display:grid;grid-template-columns:minmax(0,1fr);align-items:center;width:100%;max-width:728px;min-height:90px';
  link.before(slot);
  slot.append(link);
  link.style.justifySelf='start';
  link.style.maxWidth='100%';
  const fallback=document.createElement('span');
  fallback.textContent=img.alt || labels.advertiser;
  fallback.style.cssText='display:block;padding:10px 0;overflow-wrap:anywhere;line-height:1.5;font-size:15px';
  img.style.display='none';
  img.addEventListener('load',()=>{
   Object.assign(img.style,{display:'block',position:'',inset:'',opacity:'',pointerEvents:''});
   fallback.style.display='none';
  });
  img.addEventListener('error',()=>{img.style.display='none';fallback.style.display='block'});
  link.append(fallback);
 }
 banners.forEach(prepareBanner);
 function activate(){if(!ready||activated||sensitive||navigator.globalPrivacyControl===true||!region.optionalAllowed)return;activated=true;
 if(prefs.analytics){window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments)};window.gtag('js',new Date());window.gtag('config','G-ZNSX8VRZ2S',{allow_google_signals:false,allow_ad_personalization_signals:false});script('https://www.googletagmanager.com/gtag/js?id=G-ZNSX8VRZ2S')}
 if(prefs.ads&&allowAuto)script('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7179318481718851');
 if(prefs.ads&&measure){
  // Keep the affiliate's original link and pixel together and unmodified.
  const aside=measure.parentElement;
  measure.replaceWith(measure.content);
  aside.hidden=false;
 }
 if(prefs.ads&&allowBanner)banners.forEach(img=>{
  // A lazy image with display:none never intersects the viewport in Chromium.
  // Give it a box without covering the text or expanding the link target.
  Object.assign(img.style,{display:'block',position:'absolute',inset:'0 auto auto 0',opacity:'0',pointerEvents:'none'});
  img.loading='lazy';
  img.src=img.dataset.consentSrc;
 });
 }
 let panel,analytics,ads;
 function save(a,b){try{localStorage.setItem(key,JSON.stringify({version:1,time:Date.now(),analytics:a,ads:b}))}catch{}location.reload()}
 function ui(){const holder=document.createElement('div');holder.innerHTML=`<style>#td-privacy-open{position:fixed;bottom:10px;left:12px;z-index:9998;background:#111;color:#f4d77b;border:1px solid #846a2e;border-radius:5px;padding:8px 12px;font:12px system-ui;cursor:pointer}#td-privacy-panel{position:fixed;left:12px;bottom:58px;z-index:9999;width:min(440px,calc(100% - 24px));max-height:75vh;overflow:auto;background:#111;border:1px solid #b18d32;border-radius:10px;color:#f4f1e8;padding:20px;box-shadow:0 10px 50px #0009;font:14px/1.7 system-ui}#td-privacy-panel[hidden]{display:none}#td-privacy-panel h2{font-size:18px;margin:0 0 8px}#td-privacy-panel label{display:flex;gap:9px;margin:10px 0}#td-privacy-panel input{width:18px}#td-privacy-panel button{margin:6px 5px 0 0;border:1px solid #aa8732;background:#1c180e;color:#f4d77b;padding:9px 13px;border-radius:5px;cursor:pointer}#td-privacy-panel a{color:#f4d77b}</style><button id="td-privacy-open" type="button" aria-expanded="false">${labels.open}</button><section id="td-privacy-panel" aria-labelledby="td-privacy-title" hidden><h2 id="td-privacy-title">${labels.title}</h2><p>${labels.description}</p><label><input id="td-analytics" type="checkbox">${labels.analytics}</label><label><input id="td-ads" type="checkbox">${labels.advertising}</label><p id="td-region" style="font-size:12px"></p><p><a href="${dataUsePath}">${labels.dataUse}</a></p><button id="td-reject" type="button">${labels.reject}</button><button id="td-save" type="button">${labels.save}</button><button id="td-close" type="button">${labels.close}</button></section>`;document.body.append(holder);panel=document.getElementById('td-privacy-panel');analytics=document.getElementById('td-analytics');ads=document.getElementById('td-ads');analytics.checked=prefs.analytics;ads.checked=prefs.ads&&!noAds;
 if(noAds){ads.disabled=true;document.getElementById('td-region').textContent=labels.adFree;}
 function open(v){panel.hidden=!v;document.getElementById('td-privacy-open').setAttribute('aria-expanded',String(v));if(v)document.getElementById(consentOnly?'td-close':'td-reject').focus()}
 document.getElementById('td-privacy-open').onclick=()=>open(panel.hidden);document.getElementById('td-reject').onclick=()=>save(false,false);document.getElementById('td-save').onclick=()=>save(analytics.checked,noAds?prefs.ads:ads.checked);document.getElementById('td-close').onclick=()=>open(false);document.addEventListener('keydown',e=>{if(e.key==='Escape')open(false)});if(initial&&!sensitive){const trigger=document.getElementById('td-privacy-open');trigger.setAttribute('aria-label',labels.openLabel);trigger.textContent=labels.optional;}
 }
 ui();
 // These explicitly marked pages had no optional tags. Read-only choices
 // preserve that behavior, including for visitors who opted in elsewhere.
 if(consentOnly){
  for(const control of [analytics,ads,document.getElementById('td-reject'),document.getElementById('td-save')])control.disabled=true;
  analytics.checked=false;ads.checked=false;
  document.getElementById('td-region').textContent=labels.readOnly;
  return;
 }
 fetch('/api/privacy/region',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.json():{}).then(v=>{region={optionalAllowed:v.optionalAllowed===true};}).catch(()=>{}).finally(()=>{ready=true;const allowed=region.optionalAllowed&&!sensitive&&navigator.globalPrivacyControl!==true;if(!allowed){analytics.disabled=true;ads.disabled=true;analytics.checked=false;ads.checked=false;document.getElementById('td-region').textContent=labels.blocked}activate()});
})();


/* All pages use the homepage header and the same navigation targets. */
(()=>{'use strict';
if(document.currentScript?.hasAttribute?.('data-todoroki-consent-only')===true || document.documentElement?.hasAttribute?.('data-localized-content'))return;
const markup="<header class=\"site-header\">\n  <div class=\"wrap brand-row\">\n    <a class=\"logo\" href=\"/\" aria-label=\"TODOROKI トップページ\">TODOROKI</a>\n    <nav class=\"desktop-links\" aria-label=\"メインメニュー\">\n      <a href=\"/#latest-articles\">新着記事</a>\n      <a href=\"/#articles\">基礎</a>\n      <a href=\"/#themes\">テーマ</a>\n      <a href=\"/#pdf-library\">用語・PDF</a>\n      <a href=\"/#study\">学ぶ</a>\n      <a href=\"/#company-analysis\">ツール</a>\n    </nav>\n    <label class=\"todoroki-language-picker\">🌐 <select data-todoroki-language aria-label=\"表示言語 / Language\"><option value=\"ja\" selected>日本語</option><option value=\"en\">English</option><option value=\"es\">Español</option><option value=\"pt\">Português</option><option value=\"zh-Hant\">繁體中文</option><option value=\"zh-Hans\">简体中文</option><option value=\"ko\">한국어</option></select></label>\n    <a class=\"account-link\" href=\"/login\">\n      <svg viewBox=\"0 0 20 20\" aria-hidden=\"true\"><circle cx=\"10\" cy=\"6\" r=\"3\"/><path d=\"M4 18v-2a6 6 0 0 1 12 0v2\"/></svg>\n      ログイン\n    </a>\n  </div>\n  <nav class=\"mobile-links\" aria-label=\"メインメニュー\">\n    <a href=\"/#latest-articles\">新着記事</a>\n    <a href=\"/#articles\">基礎</a>\n    <a href=\"/#themes\">テーマ</a>\n      <a href=\"/#pdf-library\">用語・PDF</a>\n    <a href=\"/#study\">学ぶ</a>\n    <a href=\"/#company-analysis\">ツール</a>\n  </nav>\n</header>";
function update(){
 const header=document.querySelector('header.site-header')||document.querySelector('body > header');
 if(!header)return;
 // Keep the explicitly authored homepage header and its OFUSE controls.
 // This does not change privacy preferences or optional-tag activation.
 if(header.dataset.preserveHeader!=='ofuse'){
  if(document.documentElement?.lang==='ko' && header.querySelector('[data-todoroki-language]')){
   // Keep the authored language picker and Korean home link, even when the
   // picker script ran before this legacy header initializer.
   const row=header.querySelector('.brand-row');
   if(row && !row.querySelector('.account-link')){
    const login=document.createElement('a');
    login.className='account-link';
    login.href='/login';
    login.textContent='로그인';
    row.append(login);
   }
   if(!header.querySelector('.mobile-links')){
    const template=document.createElement('template');
    template.innerHTML=markup;
    const nav=template.content.querySelector('.mobile-links');
    nav.setAttribute('aria-label','전체 메뉴 (일본어)');
    const names={'#latest-articles':'새 글','#articles':'기초','#themes':'주제','#pdf-library':'용어·PDF','#study':'학습','#company-analysis':'도구'};
    for(const link of nav.querySelectorAll('a')){
     const target=link.getAttribute('href').slice(1);
     link.textContent=names[target] || link.textContent;
    }
    header.append(nav);
   }
  }else header.outerHTML=markup;
 }
 if(!document.querySelector('link[href^="/assets/site-header.css"]')){
  const css=document.createElement('link');css.rel='stylesheet';css.href='/assets/site-header.css';document.head.append(css);
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',update,{once:true});else update();
})();


/* Keep the OFUSE button in the sticky site header. */
(()=>{'use strict';
if(document.currentScript?.hasAttribute('data-todoroki-consent-only') ||
   document.currentScript?.hasAttribute('data-todoroki-no-support'))return;
if(document.documentElement?.hasAttribute?.('data-localized-content') ||
   /^\/(?:en|es|pt|zh-Hans|zh-Hant)(?:\/|$)/i.test(location.pathname) ||
   /^\/(?:login|privacy|contact|data-use)(?:\.html)?\/?$/.test(location.pathname))return;

const destination='https://ofuse.me/todoroki_gold';
const labels={
 ja:'とどろきを応援する',
 en:'Support TODOROKI',
 es:'Apoyar a TODOROKI',
 pt:'Apoiar TODOROKI',
 'zh-hans':'支持 TODOROKI',
 'zh-hant':'支持 TODOROKI'
};
function useSupportImage(link){
 if(link.querySelector('img'))return;
 const img=document.createElement('img');
 img.src='/assets/todoroki-ofuse-button-3.png';
 img.alt=link.textContent.trim();
 img.width=1209;
 img.height=238;
 img.decoding='async';
 link.classList.add('todoroki-support-image');
 link.replaceChildren(img);
}
function place(header){
 if(!header || header.querySelector('a[href="'+destination+'"]'))return;
 const block=document.createElement('div');
 block.className='todoroki-support';
 const link=document.createElement('a');
 link.href=destination;
 link.rel='noreferrer';
 const locale=document.documentElement.lang.toLowerCase();
 link.textContent=labels[locale] || labels[locale.split('-')[0]] || labels.en;
 useSupportImage(link);
 block.append(link);
 header.append(block);
}
function addSupportLinks(){
 const header=document.querySelector('header.site-header');
 document.querySelectorAll('.article-ofuse').forEach(block=>{
  if(block.querySelector('.article-ofuse-link[href="'+destination+'"]'))block.remove();
 });
 if(!header || header.dataset.preserveHeader==='ofuse')return;
 place(header);
 const style=document.createElement('style');
 style.textContent=`
 .todoroki-support{display:flex;justify-content:center;margin:0;padding:0 12px 4px}
 .todoroki-support > a.todoroki-support-image{
  display:inline-flex;align-items:center;min-height:44px;width:200px;max-width:100%;
  padding:0;border:0;border-radius:6px;background:transparent;color:#f4d77b;text-decoration:none
 }
 .todoroki-support-image > img{display:block;width:100%;height:auto}
 .todoroki-support-image:hover{filter:brightness(1.12)}
 .todoroki-support-image:focus-visible{outline:2px solid #f4d77b;outline-offset:3px}
 `;
 document.head.append(style);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addSupportLinks,{once:true});
else addSupportLinks();
})();
