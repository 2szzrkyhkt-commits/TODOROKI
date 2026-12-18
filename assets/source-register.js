(async()=>{'use strict';const box=document.getElementById('source-items'),q=document.getElementById('source-search'),count=document.getElementById('source-count');try{let selected=new URLSearchParams(location.search).get('file');if(selected&&/%[0-9a-f]{2}/i.test(selected)){try{selected=decodeURIComponent(selected)}catch{}}
q.value=selected?selected.split('/').at(-1).replace(/\.pdf$/,''):'';const response=await fetch('/assets/source-register.json');if(!response.ok)throw Error();const d=await response.json();const h=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const approvedExact=new Set(['https://www.asb-j.jp/jp/accounting_standards_system/details.html?topics_id=81','https://github.com/TheEconomist/big-mac-data']);const edinetHosts=new Set(['disclosure2.edinet-fsa.go.jp','disclosure2dl.edinet-fsa.go.jp']);
function approvedSource(raw){if(typeof raw!=='string')return null;try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;if(approvedExact.has(u.href))return u.href;if(edinetHosts.has(u.hostname)&&!u.search&&!u.hash)return u.href;return null}catch{return null}}
function renderSources(r){const raw=Array.isArray(r.sourceUrls)?r.sourceUrls:[];const urls=[...new Set(raw.map(approvedSource).filter(Boolean))];const withheld=raw.some(u=>!approvedSource(u));const list=urls.length?'<p>公開対象の参照先 / Available references</p><ul>'+urls.map(u=>'<li><a href="'+h(u)+'" target="_blank" rel="noopener">'+h(u)+'</a></li>').join('')+'</ul>':'';return list+(withheld?'<p>公開条件を確認できていない参照先は表示していません。</p>':'')}
function render(){const term=q.value.normalize('NFKC').toLowerCase();const rows=d.pdfs.filter(r=>(r.title+' '+r.file).normalize('NFKC').toLowerCase().includes(term));count.textContent=rows.length+' / '+d.pdfs.length+' PDFs';box.innerHTML=rows.map(r=>`<details style="border:1px solid #554526;padding:14px;margin:12px 0"><summary>${h(r.title)} (${h(r.lang)})</summary><p>${h(r.status)}</p><p><a href="${r.withheld?r.replacement:encodeURI(r.file)}" target="_blank" rel="noopener">${r.withheld?'公開見合わせの案内 / Unavailable':'PDF'}</a></p>${renderSources(r)}<p style="font-size:11px;overflow-wrap:anywhere">SHA-256: ${r.sha256}</p></details>`).join('')}q.oninput=render;render();q.closest?.('label')?.removeAttribute('hidden')}catch{if(box.querySelector('details')){
  const rows=Array.from(box.querySelectorAll('details'));
  const filter=()=>{
    const term=q.value.normalize('NFKC').trim().toLowerCase();
    let visible=0;
    for(const row of rows){
      const title=(row.querySelector('summary').textContent+' '+(row.dataset?.keywords||'')).normalize('NFKC').toLowerCase();
      row.hidden=!title.includes(term);
      if(!row.hidden)visible++;
    }
    count.textContent='保存済みの資料一覧を表示中　'+visible+' / '+rows.length+' PDFs';
  };
  q.oninput=filter;
  filter();
  q.closest?.('label')?.removeAttribute('hidden');
}else count.textContent='出典情報を読み込めませんでした。時間をおいて再度お試しください。'}})();
