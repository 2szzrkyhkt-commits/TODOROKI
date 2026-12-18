(() => {
  'use strict';
  const lang=document.documentElement.lang;
  const labels={
    en:['All','Clear filters','No matching documents. Try a different search or category.','terms'],
    es:['Todo','Borrar filtros','Ningún documento coincide. Prueba otra búsqueda o categoría.','términos'],
    pt:['Todos','Limpar filtros','Nenhum documento encontrado. Tente outra busca ou categoria.','termos'],
    'zh-Hans':['全部','清除筛选','未找到匹配资料。请更换关键词或类别。','个词条'],
    'zh-Hant':['全部','清除篩選','找不到相符資料。請更換關鍵字或類別。','個詞條']
  }[lang];
  if(!labels)return;
  const id=name=>document.getElementById(name);
  const norm=value=>String(value??'').normalize('NFKC').toLocaleLowerCase(lang)
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC').trim();
  const queryWords=input=>norm(input.value).split(/\s+/).filter(Boolean);
  function index(rows,keywords) {
    return Array.from(rows,row=>({row,haystack:norm(keywords(row)+' '+row.textContent)}));
  }
  function filter(rows,input,category=()=>true) {
    const words=queryWords(input);let shown=0;
    for(const {row,haystack} of rows){
      row.hidden=!(category(row)&&words.every(word=>haystack.includes(word)));
      if(!row.hidden)shown++;
    }
    return shown;
  }
  if(id('grid')&&id('category')){
    const grid=id('grid'),input=id('search'),category=id('category'),status=id('status'),count=id('count');
    const rows=index(grid.querySelectorAll('article'),r=>r.dataset.keywords);
    const clear=document.createElement('button');
    clear.type='button';clear.textContent=labels[1];category.after(clear);
    const params=new URLSearchParams(location.search);
    input.value=params.get('q')||'';
    if([...category.options].some(o=>o.value===params.get('category')))category.value=params.get('category');
    function update() {
      const shown=filter(rows,input,row=>category.value==='all'||row.dataset.filter===category.value);
      count.textContent=shown+' / '+rows.length+' PDFs';
      status.textContent=shown?'':labels[2];clear.hidden=!input.value&&category.value==='all';
      const state=new URLSearchParams();
      if(input.value.trim())state.set('q',input.value.trim());
      if(category.value!=='all')state.set('category',category.value);
      history.replaceState(null,'',location.pathname+(state.size?'?'+state:'')+location.hash);
      for(const {row} of rows){
        const open=row.querySelector('.actions a');if(!open)continue;
        const url=new URL(open.href);
        if(!/\/pdf-viewer(?:\.html)?$|\/pdf-readings\//.test(url.pathname))continue;
        for(const key of ['q','category']){if(state.has(key))url.searchParams.set(key,state.get(key));else url.searchParams.delete(key);}
        open.href=url.pathname+url.search+url.hash;
      }
    }
    input.addEventListener('input',update);category.addEventListener('change',update);
    clear.addEventListener('click',()=>{input.value='';category.value='all';update();input.focus();});
    update();return;
  }
  if(id('entries')&&id('filters')){
    const input=id('search'),filters=id('filters');
    const rows=index(id('entries').querySelectorAll('.entry'),r=>r.dataset.search);
    const categories=new Map([['',labels[0]]]);
    rows.forEach(({row})=>categories.set(row.dataset.category,row.querySelector('.category')?.textContent||row.dataset.category));
    let selected='';
    for(const [key,name] of categories){
      const button=document.createElement('button');button.type='button';button.textContent=name;
      button.dataset.filter=key;button.addEventListener('click',()=>{selected=key;update();});filters.append(button);
    }
    function update() {
      const shown=filter(rows,input,row=>!selected||row.dataset.category===selected);
      for(const button of filters.children){
        const active=button.dataset.filter===selected;button.classList.toggle('active',active);
        button.setAttribute('aria-pressed',String(active));
      }
      id('count').textContent=shown+' '+labels[3];
      id('empty').style.display=shown?'none':'block';
    }
    input.addEventListener('input',update);update();return;
  }
  if(id('source-items')){
    const input=id('source-search'),rows=index(id('source-items').querySelectorAll('details'),r=>r.dataset.keywords);
    const file=new URLSearchParams(location.search).get('file');
    if(file)try{input.value=decodeURIComponent(file).split('/').at(-1).replace(/\.pdf$/i,'');}catch{}
    const update=()=>{id('source-count').textContent=filter(rows,input)+' / '+rows.length+' PDFs';};
    input.addEventListener('input',update);update();
    input.closest?.('label')?.removeAttribute('hidden');
  }
})();
