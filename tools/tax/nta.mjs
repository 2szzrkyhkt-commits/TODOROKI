// National Tax Agency sources. No outside-host navigation, forms, scripts or images.
export const NTA_SEEDS = [
  'https://www.nta.go.jp/taxes/shiraberu/taxanswer/code/index.htm',
  'https://www.nta.go.jp/law/tsutatsu/menu.htm',
];
const PREFIX='nta:', MAX_URLS=5000, MAX_BYTES=64*1024*1024;
const NOTICE='国税庁公式索引から辿れるTax Answer・法令解釈通達の収集中。法的適用判断・全資料の網羅・廃止確認ではない。';
export function robotsAllows(text,url) {
  const groups=[];let group=null,hasRules=false;
  for(const line of text.split(/\r?\n/)) {
    const m=line.replace(/#.*$/,'').trim().match(/^([\w-]+)\s*:\s*(.*)$/);if(!m)continue;
    const key=m[1].toLowerCase(),value=m[2].trim();
    if(key==='user-agent'){
      if(!group||hasRules){group={agents:[],rules:[]};groups.push(group);hasRules=false;}
      group.agents.push(value.toLowerCase());
    }else if(group&&['allow','disallow'].includes(key)){hasRules=true;group.rules.push({allow:key==='allow',path:value});}
  }
  if(!groups.length)throw Error('INVALID_ROBOTS');
  const agent='todoroki-tax-collector',specific=groups.filter(g=>g.agents.some(a=>a!=='*'&&agent.includes(a)));
  const selected=specific.length?specific:groups.filter(g=>g.agents.includes('*'));
  const path=new URL(url).pathname;let best=-1,allowed=true;
  for(const g of selected)for(const r of g.rules){
    if(!r.path)continue;
    const exact=r.path.endsWith('$'),pattern=(exact?r.path.slice(0,-1):r.path).split('*').map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*');
    if(new RegExp('^'+pattern+(exact?'$':'')).test(path)){
      const len=r.path.replace(/[\*$]/g,'').length;
      if(len>best||(len===best&&r.allow)){best=len;allowed=r.allow;}
    }
  }
  return allowed;
}
export function ntaURL(value,base=NTA_SEEDS[0]) {
  try {
    const u=new URL(value,base);
    if(u.protocol!=='https:'||u.hostname!=='www.nta.go.jp'||u.port||u.username||u.password||u.search)return null;
    if(!/^\/(?:taxes\/shiraberu\/taxanswer|law\/tsutatsu)\//.test(u.pathname)||!/[.](?:html?|pdf)$/i.test(u.pathname))return null;
    if(/%2f|%5c|%00|%2e/i.test(u.pathname))return null;
    u.hash='';return u.href;
  }catch{return null;}
}
export function ntaLinks(html,base) {
  const found=new Set();
  // Ignore script/comment text, accept quoted and unquoted HTML href attributes.
  const clean=html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  for(const m of clean.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const raw=(m[1]??m[2]??m[3]).replace(/&amp;|&#38;|&#x26;/gi,'&');
    const url=ntaURL(raw,base);if(url)found.add(url);
  }
  return [...found];
}
export function ntaEncoding(bytes,contentType='') {
  const prefix=new TextDecoder().decode(bytes.slice(0,4096));
  return (contentType.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]||prefix.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]||'utf-8').toLowerCase();
}
// Some basic circulars use a template logo and start the document at H2.
// Accept only a matching NTA title, circular container and numbered paragraph.
function circularHeading(html,url) {
  if(!url||!ntaURL(url)||!new URL(url).pathname.startsWith('/law/tsutatsu/kihon/'))return '';
  const clean=html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const title=clean.match(/<title\b[^>]*>\s*([^<]{1,300})｜国税庁\s*<\/title>/i)?.[1].trim();
  if(!title)return '';
  const body=clean.match(/<div\s+class=["']imp-cnt-tsutatsu["']\s+id=["']bodyArea["']\s*>([\s\S]*?)<\/div\s*>/i)?.[1];
  const h=body?.match(/<h2>\s*([^<]{1,300})\s*(?:<a\b[^>]*><\/a>)?\s*<\/h2>\s*<p\s+class=["']indent1["']>\s*<strong>\s*[0-9０-９][^<]{0,40}<\/strong>\s*[^<\s]/i)?.[1].trim();
  return h===title?h:'';
}
export function ntaHTML(bytes,contentType='',url='') {
  const charset=ntaEncoding(bytes,contentType);
  const html=new TextDecoder(charset,{fatal:true}).decode(bytes);
  if(!/<html\b/i.test(html)||!/<\/html\s*>/i.test(html)||(!/<h1\b/i.test(html)&&!circularHeading(html,url))||/<title[^>]*>\s*(?:403|404|Access Denied|Error)/i.test(html))throw Error('INVALID_HTML');
  return html;
}
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');
async function bounded(r,max) {
  if(!r.body)throw Error('EMPTY_BODY');
  const reader=r.body.getReader(), chunks=[];let size=0;
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('SIZE_LIMIT');chunks.push(value);}}
  finally{await reader.cancel();}
  const out=new Uint8Array(size);let pos=0;for(const c of chunks){out.set(c,pos);pos+=c.length;}return out;
}
async function saveVerified(kv,key,value) {
  await kv.put(key,value);
  const got=await kv.get(key,'arrayBuffer');
  const want=typeof value==='string'?new TextEncoder().encode(value):value;
  if(!got||await sha(got)!==await sha(want))throw Error('READBACK_MISMATCH');
}
// Host-wide cooldown stays in the existing state key. It does not authorize retries.
function rateLimitUntil(header,now,fallback,previous=0) {
  const value=(header||'').trim();let deadline=0;
  if(/^\d+$/.test(value)){
    const seconds=Number(value);deadline=now+seconds*1000;
    if(!Number.isSafeInteger(deadline)||deadline>8640000000000000)throw Error('RETRY_AFTER_UNREPRESENTABLE');
  }else if(/^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4})$/.test(value)){
    const date=Date.parse(value);if(Number.isFinite(date))deadline=date;
  }
  return Math.max(previous||0,fallback,deadline);
}
// Production adopts an existing database only; reject malformed counters,
// duplicate queue entries and unknown targets instead of silently initializing
// or advancing an inconsistent legacy state.
function validExistingState(s,now){
  if(!s||s.schema!==1||!Array.isArray(s.known)||!Array.isArray(s.queue)||
     s.known.length>MAX_URLS||s.queue.length>s.known.length||
     !Number.isSafeInteger(s.saved)||s.saved<0||s.saved>s.known.length||
     !Number.isSafeInteger(s.bytes)||s.bytes<0||s.bytes>MAX_BYTES||
     !Number.isSafeInteger(s.scans)||s.scans<0||
     (s.limited_scans!==undefined&&(!Number.isSafeInteger(s.limited_scans)||s.limited_scans<0))||
     [s.rate_limit_until,s.next_at].some(t=>t!=null&&(!Number.isSafeInteger(t)||t<0||t>8640000000000000))||
     (s.priority_day!==undefined&&(!Number.isSafeInteger(s.priority_day)||s.priority_day<0||s.priority_day>Math.floor(now/86400000)))||
     (s.robots!=null&&(!Number.isSafeInteger(s.robots.at)||s.robots.at<0||s.robots.at>now||typeof s.robots.text!=='string'||!/^[a-f0-9]{64}$/.test(s.robots.sha256))))return false;
  const known=new Set(s.known),pending=new Set();
  if(known.size!==s.known.length||s.known.some(url=>typeof url!=='string'||ntaURL(url)!==url))return false;
  for(const item of s.queue){
    if(!item||!known.has(item.url)||pending.has(item.url)||
       !Number.isSafeInteger(item.due)||item.due<0||!Number.isSafeInteger(item.attempts)||item.attempts<0||
       (item.expects_existing!==undefined&&typeof item.expects_existing!=='boolean')||
       (item.refresh_epoch!==undefined&&(!Number.isSafeInteger(item.refresh_epoch)||item.refresh_epoch<0)))return false;
    pending.add(item.url);
  }
  return true;
}
// Only the old admission limit can be migrated. Do not clear an access,
// storage or retry stop, change a deadline, or seed missing targets.
function resumeKnownQueue(state,knownURLs,now) {
  if(state.blocked!=='URL_BUDGET'||state.schema!==1||state.rate_limit_until>now||state.next_at>now||
     !Array.isArray(state.known)||knownURLs.size!==state.known.length||knownURLs.size>MAX_URLS||
     !Array.isArray(state.queue)||!state.queue.length||state.queue.length>knownURLs.size||
     !Number.isSafeInteger(state.bytes)||state.bytes<0||state.bytes>MAX_BYTES||
     !Number.isSafeInteger(state.saved)||state.saved<0||state.saved>knownURLs.size||
     !Number.isSafeInteger(state.scans)||state.scans<0||
     (state.limited_scans!==undefined&&(!Number.isSafeInteger(state.limited_scans)||state.limited_scans<0)))return;
  const pending=new Set();
  for(const q of state.queue){
    if(typeof q?.url!=='string'||!knownURLs.has(q.url)||pending.has(q.url)||
       !Number.isSafeInteger(q.due)||q.due<0||!Number.isSafeInteger(q.attempts)||q.attempts<0)return;
    pending.add(q.url);
  }
  state.discovery_limit=state.blocked;
  delete state.blocked;
}
// A URL can leave the queue only once per pass. A page receipt in the same
// pass as a still-queued URL therefore predates a lost state write or a failed
// page readback. Restore its byte reservation once, never the page count until
// the raw and metadata have both verified. This uses the existing page read.
function confirmedVersions(state,item,previous,id) {
  const review=()=>{state.blocked='ACCOUNTING_REVIEW';throw Error(state.blocked);};
  const valid=v=>v&&typeof v==='object'&&/^[a-f0-9]{64}$/.test(v.sha256)&&Number.isSafeInteger(v.bytes)&&v.bytes>0&&v.bytes<=4*1024*1024;
  const versions=new Map();
  if(previous){
    if(!valid(previous)||previous.url!==item.url||previous.raw_key!==PREFIX+'raw:'+id+':'+previous.sha256)review();
    if(previous.versions!==undefined){
      if(!Array.isArray(previous.versions)||previous.versions.length>4096)review();
      for(const version of previous.versions){
        if(!valid(version)||versions.has(version.sha256))review();
        versions.set(version.sha256,version.bytes);
      }
      if(versions.get(previous.sha256)!==previous.bytes)review();
    }else versions.set(previous.sha256,previous.bytes);
  }
  // A raw reservation is a debit, not proof of successful content readback.
  // Carry only verified reservations from prior failed metadata attempts.
  if(item.verified_reserved_versions!==undefined){
    const proof=item.verified_reserved_versions,reserved=item.reserved_raw_keys;
    if(!Array.isArray(proof)||proof.length>4096||!Array.isArray(reserved))review();
    const seen=new Set();
    for(const v of proof){
      if(!valid(v)||seen.has(v.sha256)||!reserved.includes(PREFIX+'raw:'+id+':'+v.sha256)||
         (versions.has(v.sha256)&&versions.get(v.sha256)!==v.bytes))review();
      seen.add(v.sha256);versions.set(v.sha256,v.bytes);
    }
    if(versions.size>4096)review();
  }
  return versions;
}
function pageReceipt(state,item,previous,id,hash,debit) {
  const pass=state.scans+(state.limited_scans||0);
  const prior=previous?.receipt;
  const review=()=>{state.blocked='ACCOUNTING_REVIEW';throw Error(state.blocked);};
  if(!Number.isSafeInteger(pass)||pass<0)review();
  if(prior!=null){
    if(!Number.isSafeInteger(prior.pass)||prior.pass<0||prior.pass>pass||
       typeof prior.first!=='boolean'||typeof prior.debit!=='boolean'||
       (prior.refresh_epoch!==undefined&&(!Number.isSafeInteger(prior.refresh_epoch)||prior.refresh_epoch<0)))review();
    if(prior.pass===pass&&(prior.refresh_epoch??null)===(item.refresh_epoch??null)){
      if(previous.url!==item.url||previous.raw_key!==PREFIX+'raw:'+id+':'+previous.sha256||
         !/^[a-f0-9]{64}$/.test(previous.sha256)||!Number.isSafeInteger(previous.bytes)||
         previous.bytes<=0||previous.bytes>4*1024*1024)review();
      const reserved=item.reserved_raw_keys||[];
      if(prior.debit&&!reserved.includes(previous.raw_key)){
        if(state.bytes+previous.bytes>MAX_BYTES)review();
        state.bytes+=previous.bytes;
        item.reserved_raw_keys=[...reserved,previous.raw_key];
      }
      // Do not overwrite the only recovery evidence with a different version.
      if(hash!==previous.sha256)review();
      return prior;
    }
  }
  return {pass,first:!previous,debit,...(item.refresh_epoch!==undefined?{refresh_epoch:item.refresh_epoch}:{})};
}
// Only the production entry point uses this guard. It is deliberately NOT a
// distributed lock: KV has no atomic compare-and-set. Keep a single writer.
// If an invocation ends before its checkpoint changes, upstream response and
// raw/version accounting are ambiguous; refuse further collection until review.
let productionActive=false;
export async function guardedNtaTick(env,options={}) {
  if(productionActive)return {at:new Date(options.now??Date.now()).toISOString(),state:'busy',code:'CONCURRENT_TICK',saved:0,checked:0,failed:[],verified:[]};
  productionActive=true;
  try{return await ntaTick(env,{...options,checkpoint:true});}
  finally{productionActive=false;}
}
export async function ntaTick(env,{fetcher=fetch,now,clock,checkpoint=false,priorityRefresh=false,expectedDigest,recordDigest,verifyPage,recordPage,requireExistingState=false}={}) {
  // Explicit now keeps existing fixtures deterministic; production samples real
  // time again at response receipt rather than shortening Retry-After by latency.
  const readClock=clock||(now===undefined?()=>Date.now():()=>now);
  now??=readClock();
  const kv=env.TAX;
  const persisted=await kv.get(PREFIX+'state','json');
  let state=persisted||{schema:1,queue:NTA_SEEDS.map(url=>({url,attempts:0,due:0})),known:[...NTA_SEEDS],saved:0,bytes:0,scans:0};
  let report={at:new Date(now).toISOString(),state:'collecting',saved:0,checked:0,failed:[],verified:[],notice:NOTICE,unqueued_link_observations:0,attempted:0,raw_saved:0,reused_versions:0,legacy_version_reconciliations:0,priority_attempted:0};
  const digest=(value)=>sha(new TextEncoder().encode(JSON.stringify(value??null)));
  const snapshot=(checkpoint||recordDigest||expectedDigest!==undefined)?await digest(persisted):null;
  if((requireExistingState&&!validExistingState(persisted,now))||(expectedDigest!=null&&snapshot!==expectedDigest)){
    return {...report,state:'blocked',blocked:'COORDINATOR_STATE_REVIEW'};
  }
  const knownURLs=new Set(state.known);
  if(state.blocked==='URL_BUDGET')resumeKnownQueue(state,knownURLs,now);
  if(state.blocked||state.rate_limit_until>now||state.next_at>now){
    if(recordDigest)recordDigest(snapshot);
    return {...report,state:state.blocked?'blocked':state.rate_limit_until>now?'rate_limited':'waiting',...summary(state,now)};
  }
  if(checkpoint){
    // One fixed, private key, one verified write per active normal cycle.
    // A matching prior marker means the previous checkpoint did not advance;
    // do not guess whether a body, metadata, or Retry-After was persisted.
    const marker=await kv.get(PREFIX+'checkpoint','json');
    if(marker!==null&&marker!==undefined&&
       (marker.schema!==1||!(/^[a-f0-9]{64}$/.test(marker.snapshot))||
        !Number.isSafeInteger(marker.started_at)||marker.started_at<0||marker.snapshot===snapshot)){
      return {...report,...summary(state,now),state:'blocked',blocked:'CHECKPOINT_REVIEW'};
    }
    await saveVerified(kv,PREFIX+'checkpoint',JSON.stringify({schema:1,snapshot,started_at:now}));
  }
  // Refresh the two official entry indexes even if a permanent failure keeps the
  // ordinary pass open. Reuse the same two-document budget and host restrictions.
  // A refresh is a distinct receipt within the pass, not a second ordinary pass.
  if(priorityRefresh){
    const day=Math.floor(now/86400000);
    if(!Number.isSafeInteger(state.priority_day)||state.priority_day<day){
      for(const url of NTA_SEEDS){
        if(knownURLs.has(url)&&!state.queue.some(q=>q.url===url))
          state.queue.push({url,attempts:0,due:0,refresh_epoch:day,expects_existing:true});
      }
      state.priority_day=day;
    }
  }
  let robotsReady=true;
  if(!state.robots||now-state.robots.at>=24*3600000){
    try{
      const r=await fetcher('https://www.nta.go.jp/robots.txt',{redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'User-Agent':'TODOROKI-Tax-Collector/1.0'}});
      const receivedAt=Math.max(now,readClock());
      if(r.status===401||r.status===403){state.blocked='UPSTREAM_ACCESS_DENIED';throw Error('HTTP_'+r.status);}
      if(r.status===429){
        try{state.rate_limit_until=rateLimitUntil(r.headers.get('retry-after'),receivedAt,receivedAt+3600000,state.rate_limit_until);}
        catch(e){state.blocked='RETRY_AFTER_UNREPRESENTABLE';throw e;}
        throw Error('HTTP_429');
      }
      if(r.status!==200)throw Error('ROBOTS_HTTP');
      const raw=await bounded(r,64*1024),text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
      robotsAllows(text,NTA_SEEDS[0]);state.robots={at:now,text,sha256:await sha(raw)};
    }catch(e){robotsReady=false;report.failed.push({url:'https://www.nta.go.jp/robots.txt',code:/^(HTTP_(401|403|429)|RETRY_AFTER_UNREPRESENTABLE)$/.test(e.message)?e.message:'ROBOTS_UNAVAILABLE'});}
  }
  // Two documents at most, plus one robots refresh per day, on the existing cadence.
  for(let n=0;robotsReady&&n<2;n++) {
    // Existing queues may contain hundreds of Tax Answer URLs before any circular.
    // Alternate families without adding requests or moving not-yet-due failures.
    const family=url=>new URL(url).pathname.startsWith('/law/tsutatsu/')?'tsutatsu':'taxanswer';
    const isPriority=q=>priorityRefresh&&NTA_SEEDS.includes(q.url);
    const ordinary=q=>q.due<=now&&!isPriority(q);
    let at=n===0&&priorityRefresh?state.queue.findIndex(q=>q.due<=now&&isPriority(q)):-1;
    if(at<0)at=state.queue.findIndex(q=>ordinary(q)&&family(q.url)===(state.next_family||'taxanswer'));
    if(at<0)at=state.queue.findIndex(ordinary);
    if(at<0)at=state.queue.findIndex(q=>q.due<=now);if(at<0)break;
    const item=state.queue[at];if(!ntaURL(item.url))throw Error('INVALID_QUEUE_URL');
    const selectedFamily=family(item.url);
    state.next_family=selectedFamily==='taxanswer'?'tsutatsu':'taxanswer';
    try {
      if(!robotsAllows(state.robots.text,item.url)){state.blocked='ROBOTS_DISALLOW';throw Error('ROBOTS_DISALLOW');}
      report.attempted++;if(isPriority(item))report.priority_attempted++;
      const r=await fetcher(item.url,{redirect:'manual',headers:{'User-Agent':'TODOROKI-Tax-Collector/1.0','Accept':'text/html,application/pdf'},signal:AbortSignal.timeout(15000)});
      const receivedAt=Math.max(now,readClock());
      report.checked++;
      if(r.status===401||r.status===403){state.blocked='UPSTREAM_ACCESS_DENIED';throw Error('HTTP_'+r.status);}
      if(r.status!==200){
        const error=Error('HTTP_'+r.status),retry=r.headers.get('retry-after');
        if(r.status===429){error.rateLimited=true;error.retryAfter=retry;error.receivedAt=receivedAt;}
        else if(retry){try{error.retryAt=rateLimitUntil(retry,receivedAt,0);}catch{state.blocked='RETRY_AFTER_UNREPRESENTABLE';throw Error(state.blocked);}}
        throw error;
      }
      const type=r.headers.get('content-type')||'',pdf=/[.]pdf$/i.test(item.url);
      if(!(pdf?/^application\/pdf\b/i:/^text\/html\b/i).test(type))throw Error('CONTENT_TYPE');
      const raw=await bounded(r,pdf?4*1024*1024:1024*1024);
      let html=null;
      if(pdf){if(new TextDecoder().decode(raw.slice(0,5))!=='%PDF-'||!new TextDecoder().decode(raw.slice(-1024)).includes('%%EOF'))throw Error('INVALID_PDF');}
      else html=ntaHTML(raw,type,item.url);
      const links=html?ntaLinks(html,item.url):[];
      // Cap queue admission, not verification of an already admitted page.
      // Keep ALL links in private metadata. For later reconciliation subtract
      // known from page.links. Older versions remain in raw:<id>:<hash>.
      const candidates=links.filter(u=>!knownURLs.has(u));
      const additions=candidates.slice(0,Math.max(0,MAX_URLS-state.known.length));
      const unqueued=candidates.length-additions.length;
      const id=await sha(new TextEncoder().encode(item.url)),hash=await sha(raw),key=PREFIX+'raw:'+id+':'+hash;
      const previous=await kv.get(PREFIX+'page:'+id,'json');
      // Across DO restarts/locations, a current state hash alone does not prove
      // an individually cached page is current. Compare prior verified digests.
      if(verifyPage&&!await verifyPage(id,await digest(previous))){
        state.blocked='COORDINATOR_PAGE_REVIEW';throw Error(state.blocked);
      }
      const changed=previous?.sha256!==hash;
      const versions=confirmedVersions(state,item,previous,id);
      if(!previous&&(item.expects_existing===true||item.refresh_epoch!==undefined||state.saved>=state.known.length)){state.blocked='ACCOUNTING_REVIEW';throw Error(state.blocked);}
      const recorded=versions.has(hash);
      if(recorded&&versions.get(hash)!==raw.length){state.blocked='ACCOUNTING_REVIEW';throw Error(state.blocked);}
      if(!recorded&&versions.size>=4096){state.blocked='ACCOUNTING_REVIEW';throw Error(state.blocked);}
      const debit=changed&&!recorded;
      const receipt=pageReceipt(state,item,previous,id,hash,debit);
      // Queue-local reservations survive failed metadata saves. Never reduce legacy totals.
      const reserved=Array.isArray(item.reserved_raw_keys)&&item.reserved_raw_keys.includes(key);
      if(debit&&!reserved&&state.bytes+raw.length>MAX_BYTES){state.blocked='STORAGE_BUDGET';throw Error('STORAGE_BUDGET');}
      const title=html?circularHeading(html,item.url)||html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i)?.[1].replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim():null;
      const encoding=pdf?null:ntaEncoding(raw,type);
      const meta={url:item.url,source:'国税庁',source_url:item.url,checked_at:report.at,sha256:hash,bytes:raw.length,raw_key:key,content_type:type,encoding,title:title||'国税庁公式資料',links,license_url:'https://www.nta.go.jp/chuijiko/copy.htm',notice:NOTICE};
      meta.receipt=receipt;
      versions.set(hash,raw.length);
      meta.versions=[...versions].map(([sha256,bytes])=>({sha256,bytes}));
      if(unqueued)meta.unqueued_link_count=unqueued;
      if(debit){
        // Reserve before writing so a failed metadata write cannot undercount storage.
        if(!reserved){
          state.bytes+=raw.length;
          item.reserved_raw_keys=[...(Array.isArray(item.reserved_raw_keys)?item.reserved_raw_keys:[]),key];
        }
        // A former version not in the upgraded ledger is not assumed accounted.
        // Verify it without overwriting; conservatively debit it for later review.
        const old=await kv.get(key,'arrayBuffer');
        if(old){
          if(await sha(old)!==hash||old.byteLength!==raw.length)throw Error('READBACK_MISMATCH');
          report.reused_versions++;
          if(!reserved)report.legacy_version_reconciliations++;
        }else{await saveVerified(kv,key,raw);report.raw_saved++;}
        if(!(item.verified_reserved_versions||[]).some(v=>v.sha256===hash)){
          item.verified_reserved_versions=[...(item.verified_reserved_versions||[]),{sha256:hash,bytes:raw.length}];
        }
      }
      else {
        const old=await kv.get(key,'arrayBuffer');
        if(!old||await sha(old)!==hash||old.byteLength!==raw.length)throw Error('READBACK_MISMATCH');
        if(changed)report.reused_versions++;
      }
      await saveVerified(kv,PREFIX+'page:'+id,JSON.stringify(meta));
      if(recordPage)recordPage(id,await digest(meta));
      if(unqueued){
        state.discovery_limit='URL_BUDGET';
        // Per verified source in this tick, not a distinct document count.
        report.unqueued_link_observations+=unqueued;
      }
      if(changed)report.saved++;
      if(receipt.first)state.saved++;
      state.queue.splice(at,1);state.known.push(...additions);
      for(const url of additions)knownURLs.add(url);
      state.queue.push(...additions.map(url=>({url,attempts:0,due:0})));
      report.last_verified={url:item.url,sha256:hash,bytes:raw.length,encoding,title:meta.title.slice(0,300),source_family:selectedFamily,readback:true};
      report.verified.push(report.last_verified);
      state.last_verified_at=new Date(Math.max(now,readClock())).toISOString();
    } catch(e) {
      // Do not rotate/dequeue a failed target or mistake it for a completed scan.
      const code=/^(HTTP_\d+|SIZE_LIMIT|CONTENT_TYPE|INVALID_HTML|INVALID_PDF|READBACK_MISMATCH|ACCOUNTING_REVIEW|COORDINATOR_PAGE_REVIEW|STORAGE_BUDGET|ROBOTS_DISALLOW|RETRY_AFTER_UNREPRESENTABLE)$/.test(e.message)?e.message:'FETCH_OR_STORAGE_FAILED';
      item.attempts++;item.due=Math.max(Number.isFinite(e.retryAt)?e.retryAt:0,now+Math.min(24*3600000,3600000*2**Math.min(item.attempts-1,5)));
      if(e.rateLimited){
        try{state.rate_limit_until=rateLimitUntil(e.retryAfter,e.receivedAt,Math.max(item.due,e.receivedAt+Math.min(24*3600000,3600000*2**Math.min(item.attempts-1,5))),state.rate_limit_until);item.due=state.rate_limit_until;}
        catch{state.blocked='RETRY_AFTER_UNREPRESENTABLE';}
      }
      report.failed.push({url:item.url,code});
      // A host 429 suppresses the second document, regardless of source family.
      if(state.blocked||e.rateLimited)break;
    }
  }
  if(robotsReady&&!state.blocked&&!(state.rate_limit_until>now)&&!state.queue.length){
    // A known-only pass must never imply closure. Keep this flag across
    // refreshes until the archived overflow has been independently reconciled.
    if(state.discovery_limit){state.limited_scans=(state.limited_scans||0)+1;report.state='scan_limited';}
    else {state.scans++;report.state='scan_complete';}
    state.next_at=now+24*3600000;state.queue=state.known.map(url=>({url,attempts:0,due:0,expects_existing:true}));
  }
  const diagnostics=summary(state,now);
  // Priority: permanent block, host cooldown, observed failure, completed scan, due-wait.
  // Queue deadlines are diagnostic only; never advance retries or add requests.
  if(state.blocked)report.state='blocked';else if(state.rate_limit_until>now)report.state='rate_limited';else if(report.failed.length)report.state='retry_wait';
  else if(report.state!=='scan_complete'&&state.queue.length&&diagnostics.due_count===0&&diagnostics.deferred_count===state.queue.length)report.state='retry_wait';
  state.last_run=report.at;
  await saveVerified(kv,PREFIX+'state',JSON.stringify(state));
  if(recordDigest)recordDigest(await digest(state));
  report={...report,...diagnostics};
  await saveVerified(kv,PREFIX+'status',JSON.stringify(report));
  return report;
}
function summary(s,now){
  let due_count=0,deferred_count=0,next_retry_at=null;
  // One bounded pass over the existing queue; no URLs or per-target data exposed.
  // next_retry_at is the earliest future queue deadline in epoch milliseconds,
  // not a promise to run then: blocked and next_at still take precedence.
  for(const item of s.queue){
    if(item.due<=now)due_count++;
    else if(item.due>now){deferred_count++;if(next_retry_at===null||item.due<next_retry_at)next_retry_at=item.due;}
  }
  return {known:s.known.length,pages_saved:s.saved,unsaved_known:Number.isSafeInteger(s.saved)&&s.saved>=0&&s.saved<=s.known.length?s.known.length-s.saved:null,queue_remaining:s.queue.length,stored_version_bytes:s.bytes,completed_scans:s.scans,blocked:s.blocked||null,next_at:s.next_at||null,rate_limit_until:s.rate_limit_until||null,due_count,deferred_count,next_retry_at,
    discovery_limit:s.discovery_limit||null,limited_scans:s.limited_scans||0,last_verified_at:s.last_verified_at||null,priority_pending:s.queue.filter(q=>q.refresh_epoch!==undefined).length};
}

