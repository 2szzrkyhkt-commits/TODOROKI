import {createToolV2} from './tool-entry-v2.mjs';
import {readHomePopular, refreshHomePopular} from './home-popular.mjs';
import {taxPublicFeed} from './tax-public-feed.mjs';
const ORIGIN = 'https://todoroki-gold.com';
// Only byte-identical PDF aliases share a canonical target. Keep downloads and ranges intact.
const PDF_CANONICAL = new Map([
 ['/pdf/M&Aと資本配分_企業価値を高める再編の見方.pdf','/pdf/M&Aと資本配分_企業価値を高める再編の見方.pdf'],
 ['/pdf/日本企業_M&A産業再編_黒金4P.pdf','/pdf/日本企業_M&A産業再編_黒金4P.pdf'],
 ['/pdf/Amazon輸入ビジネス_価格差と相乗り販売_修正版.pdf','/pdf/Amazon輸入ビジネス_価格差と相乗り販売.pdf'],
 ['/pdf/Amazon輸入ビジネス_価格差と相乗り販売.pdf','/pdf/Amazon輸入ビジネス_価格差と相乗り販売.pdf'],
 ['/pdf/社会的選好_情報共有_フリーライド_黒金.pdf','/pdf/社会的選好と情報共有_仕事仲間の協力_改訂版.pdf'],
 ['/pdf/社会的選好と情報共有_仕事仲間の協力.pdf','/pdf/社会的選好と情報共有_仕事仲間の協力_改訂版.pdf'],
 ['/pdf/社会的選好と情報共有_仕事仲間の協力_改訂版.pdf','/pdf/社会的選好と情報共有_仕事仲間の協力_改訂版.pdf']
]);
const BULL_VIDEO_PATHS = new Set(['/assets/bull-mobile.mp4', '/todoroki-hero-clean.mp4']);

async function serveBullVideo(request, assets) {
  const range = request.method === 'GET'
    ? /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('Range') || '')
    : null;
  if (!range || (!range[1] && !range[2])) return assets.fetch(request);

  const assetHeaders = new Headers(request.headers);
  assetHeaders.delete('Range');
  assetHeaders.delete('If-Range');
  assetHeaders.set('Accept-Encoding', 'identity');
  const response = await assets.fetch(new Request(request, { headers: assetHeaders }));
  if (response.status !== 200) return response;
  const ifRange = request.headers.get('If-Range');
  const etag = response.headers.get('ETag');
  if (ifRange && (!etag || etag.startsWith('W/') || ifRange !== etag)) return response;

  const bytes = await response.arrayBuffer();
  const size = bytes.byteLength;
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[2] && range[1] ? Math.min(Number(range[2]), size - 1) : size - 1;
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'no-store');
  headers.delete('Content-Encoding');

  if (start >= size || end < start) {
    headers.set('Content-Range', `bytes */${size}`);
    headers.set('Content-Length', '0');
    return new Response(null, { status: 416, headers });
  }

  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

const SESSION = '__Host-todoroki_session';
const CHALLENGE = '__Host-todoroki_challenge';
const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const hash = async text => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}
function json(data, status = 200, cookies = []) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(data), { status, headers });
}
const cookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
function readCookie(request, name) {
  return (request.headers.get('Cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1) || '';
}
async function body(request) {
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) throw new Error('input');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('input');
  const chunks = []; let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 2048) { await reader.cancel(); throw new Error('input'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function limit(db, key, seconds, maximum) {
  const bucket = Math.floor(now() / seconds);
  const row = await db.prepare(`INSERT INTO auth_rate_limits (id, hits, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET hits = hits + 1 WHERE hits < ? RETURNING hits`)
    .bind(`${key}:${bucket}`, (bucket + 1) * seconds, maximum).first();
  return Boolean(row);
}

// Paid Okamura PDF sales were retired on 2026-10-29.
const RETIRED_SALES_PATHS = new Set([
  '/premium', '/api/shop', '/api/checkout', '/api/purchases/confirm',
  '/api/download/okamura-7994', '/api/stripe/webhook'
]);
function retiredSalesResponse(path) {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' };
  if (path.startsWith('/api/')) return new Response(JSON.stringify({ error: '有料PDFの販売・配信は終了しました。' }), {
    status: 410, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' }
  });
  return new Response('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>有料PDFの提供終了｜TODOROKI</title><main><h1>有料PDFの提供は終了しました</h1><p>オカムラの旧有料PDFは、現在販売・配信していません。</p><p><a href="/pdf-library">公開中のPDF一覧</a> · <a href="/contact">お問い合わせ</a></p></main></html>', {
    status: 410, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
  });
}

const TOOL_AUDIENCE = 'todoroki-us-economy-data';
const TOOLS = {
us: {aud: TOOL_AUDIENCE, url:'https://todoroki-us-economy-data.easysquid66.chatgpt.site'},
jp: {aud: 'todoroki-economy-data', url:'https://todoroki-economy-data.easysquid66.chatgpt.site'},
equity: {aud: 'todoroki-equity-lab', url:'https://todoroki-equity-lab.easysquid66.chatgpt.site'}
};
const b64u = value => btoa(String.fromCharCode(...encoder.encode(JSON.stringify(value)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function unb64u(value) { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), c=>c.charCodeAt(0)))); }
async function toolFingerprint(secret, ua) { return sign(secret, 'tool-fingerprint-v1:' + ua); }
async function toolToken(secret, payload) { const value=b64u(payload);return value+'.'+await sign(secret,'tool-gate-v1:'+value); }
async function checkToolToken(secret, token, diagnostic = {}) {
  if(typeof token!=='string'||token.length>1800)return null;
  const parts=token.split('.');if(parts.length!==2||!/^[a-zA-Z0-9_-]+$/.test(parts[0])||!/^[a-f0-9]{64}$/.test(parts[1]))return null;
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes=Uint8Array.from(parts[1].match(/../g), x=>parseInt(x,16));
  if(!await crypto.subtle.verify('HMAC',key,bytes,encoder.encode('tool-gate-v1:'+parts[0])))return null;
  // Report payload-specific reasons only after authenticating its signature.
  try {
    const p=unb64u(parts[0]);
    if(!Object.values(TOOLS).some(t=>t.aud===p.aud)||!Number.isInteger(p.exp)){diagnostic.reason='invalid_claims';return null;}
    if(p.exp<=now()){diagnostic.reason='expired';return null;}
    if(p.exp>now()+1805){diagnostic.reason='invalid_expiry';return null;}
    return p;
  }catch{return null;}
}
const toolV2=Object.fromEntries(['equity','jp','us'].map(slug=>[slug,createToolV2({sign,hash,toolToken,toolFingerprint},slug)]));
const toolV2ByAudience=Object.fromEntries(Object.entries(TOOLS).map(([slug,tool])=>[tool.aud,toolV2[slug]]));
// Protocol selection only: WebKit can send a desktop-shaped UA on iPhone navigation.
function prefersToolProof(request,slug){
  const ua=request.headers.get('User-Agent')||'';
  // Japan equity also saw production legacy client mismatches on Windows.
  if(slug==='equity' && (/\bWindows NT\b/i.test(ua)||request.headers.get('Sec-CH-UA-Platform')==='"Windows"'))return true;
  return request.headers.get('Sec-CH-UA-Mobile')==='?1'||/\b(?:iPhone|iPad|iPod|Android)\b/i.test(ua)||
    (/\bAppleWebKit\//.test(ua)&&/\bSafari\//.test(ua)&&!/\b(?:Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|FxiOS|Firefox|OPiOS)\//.test(ua));
}
async function toolGate(request, env, path) {
  const requestedLocale=new URL(request.url).searchParams.get('lang');
  const locale=['en','es','pt','zh-Hans','zh-Hant'].includes(requestedLocale)?requestedLocale:'ja';
  const back=()=>new Response(null,{status:303,headers:{Location:ORIGIN+(locale==='ja'?'/':'/'+locale+'/')+'#company-analysis','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  if(!env.AUTH_SECRET||env.AUTH_SECRET.length<40)return json({error:'ツールの入場設定を確認してください。'},503);
  const finishSlug=path.match(/^\/api\/tools\/(equity|jp|us)-finish$/)?.[1];
  if(finishSlug)return toolV2[finishSlug].finish(request,env);
  const slug=path.slice('/api/tools/'.length);
  const tool=Object.hasOwn(TOOLS,slug)?TOOLS[slug]:null;
  if(tool) {
    // Recovery does not issue a token. The form must pass the existing POST
    // Origin and Fetch Metadata checks before access is granted.
    const entryPage = () => {
        const label = {jp:'日本経済データ', us:'米国経済データ', equity:'企業分析ツール β版'}[path.split('/').pop()];
        return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${label}｜TODOROKI</title><style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:#000;color:white;font:1rem system-ui;text-align:center}button{padding:.8rem 1.2rem;font:inherit}</style><main><h1>${label}</h1><p>アクセス元を確認できませんでした。下のボタンから開き直してください。</p><form method="post"><button>ツールを開く</button></form>${'<p><a href="'+path+'?flow=v2'+(locale==='ja'?'':'&amp;lang='+encodeURIComponent(locale))+'" style="color:#d4af37">スマートフォン向けの入場確認を試す</a></p>'}<p><a href="/#company-analysis" style="color:#d4af37">ツール一覧へ戻る</a></p></main></html>`, {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://*.chatgpt.site; frame-ancestors 'none'"}});
    };
    const fetchSite = request.headers.get('Sec-Fetch-Site');
    if (request.method === 'POST') {
      if (request.headers.get('Origin') !== ORIGIN ||
          (fetchSite && fetchSite !== 'same-origin')) return back();
    } else if (request.method === 'GET') {
      const referer = request.headers.get('Referer');
      if (!referer && fetchSite !== 'same-origin') {
        return entryPage();
      }
      if (referer) {
        try { if (new URL(referer).origin !== ORIGIN) return entryPage(); } catch { return entryPage(); }
      }
      if (fetchSite && !['same-origin','none'].includes(fetchSite)) return entryPage();
    } else {
      return json({error:'Method not allowed'},405);
    }
    const flow=new URL(request.url).searchParams.get('flow');
    const handler=toolV2[slug];
    if(flow==='v2')return handler.start(request,env,locale);
    if(flow==='auto'||(flow===null&&prefersToolProof(request,slug))){
      const mobile=await handler.start(request,env,locale);
      // No ticket was returned at start. Never fall back once a handshake has begun.
      if(mobile.status!==429&&!(slug==='equity'&&flow==='auto'&&mobile.status===503))return mobile;
    }
    const fp=await toolFingerprint(env.AUTH_SECRET,request.headers.get('User-Agent')||'');
    const token=await toolToken(env.AUTH_SECRET,{aud:tool.aud,kind:'entry',iat:now(),exp:now()+60,fp,nonce:crypto.randomUUID()});
    const destination=new URL(tool.url+'/enter');
    destination.searchParams.set('t',token);
    if(locale!=='ja') destination.searchParams.set('lang',locale);
    return new Response(null,{status:303,headers:{Location:destination.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}});
  }
  if(path==='/api/tools/verify') {
    // Fixed enum headers distinguish our rejection from an upstream edge 403.
    // Never include tickets, UA values, cookies, or derived fingerprints.
    const reply=(data,status=200,reason='ok')=>{
      const response=json(data,status);
      response.headers.set('X-Todoroki-Verify','v1');
      response.headers.set('X-Todoroki-Verify-Result',reason);
      return response;
    };
    if(request.method!=='POST')return reply({error:'Method not allowed'},405,'invalid_request');
    let input;try{input=await body(request);}catch{return reply({valid:false},400,'invalid_request');}
    if(input?.kind==='prepare-v2'||input?.kind==='entry-v2'){
      const handler=Object.hasOwn(toolV2ByAudience,input?.aud)?toolV2ByAudience[input.aud]:null;
      if(!handler)return reply({valid:false},403,'invalid_ticket');
      return input.kind==='prepare-v2'?handler.prepare(input,env):handler.enter(input,env);
    }
    const diagnostic={};
    const p=await checkToolToken(env.AUTH_SECRET,input?.token,diagnostic);
    if(!p)return reply({valid:false},403,diagnostic.reason||'invalid_ticket');
    if(p.aud!==(input.aud||TOOL_AUDIENCE)||!['entry','session'].includes(p.kind)||p.kind!==input.kind||typeof input.ua!=='string'||input.ua.length>700)return reply({valid:false},403,'request_mismatch');
    const fp=await toolFingerprint(env.AUTH_SECRET,input.ua);
    if(p.fp!==fp)return reply({valid:false},403,'client_mismatch');
    if(p.kind==='entry')return reply({valid:true,session:await toolToken(env.AUTH_SECRET,{aud:p.aud,kind:'session',iat:now(),exp:now()+1800,fp,nonce:crypto.randomUUID()}),expires:now()+1800});
    return reply({valid:true,expires:p.exp});
  }
  return json({error:'Not found'},404);
}

export default {
  async scheduled(event, env) {
    await refreshHomePopular(env, event.scheduledTime);
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (BULL_VIDEO_PATHS.has(url.pathname)) return serveBullVideo(request, env.ASSETS);
    if (url.pathname === '/api/home-popular') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
      try {
        const response = json(await readHomePopular(env.DB));
        response.headers.set('Cache-Control', 'public, max-age=300, s-maxage=300');
        return response;
      } catch {
        return json({ error: 'Popular articles unavailable' }, 503);
      }
    }
    if(url.pathname==='/api/tax-public-links')return new Response(null,{status:410,headers:{'Cache-Control':'no-store'}});
    if(url.pathname==='/api/tax-catalog')return taxPublicFeed(request,env);
    let decodedPath; try { decodedPath = decodeURIComponent(url.pathname).normalize('NFC'); } catch { decodedPath = ''; }
    const retiredPath = decodedPath.replace(/\/$/, '').replace(/\.html$/, '');
    if (RETIRED_SALES_PATHS.has(retiredPath)) return retiredSalesResponse(retiredPath);
    if (["/pdf/会計公準_企業会計を支える3つの前提.pdf"].includes(decodedPath)) return new Response(null, { status: 302, headers: { Location: '/accounting-materials-update', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    if (["/pdf/japan_companies_top10_20260929.pdf", "/pdf/日本企業10社の比較評価_2026年9月29日時点.pdf", "/pdf/en/japan-companies-comparison.pdf", "/pdf/zh-Hans/japan-companies-comparison.pdf", "/pdf/es/japan-companies-comparison.pdf", "/pdf/zh-Hant/japan-companies-comparison.pdf", "/pdf/pt/japan-companies-comparison.pdf"].includes(decodedPath)) return new Response(null, { status: 302, headers: { Location: '/company-comparison-method', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    if (url.pathname === '/api/privacy/region') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
      const restricted = new Set(['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IS','IE','IT','LV','LI','LT','LU','MT','NL','NO','PL','PT','RO','SK','SI','ES','SE','GB','CH']);
      const country = request.cf?.country;
      return json({ optionalAllowed: typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX' && !restricted.has(country) });
    }
    if (!url.pathname.startsWith('/api/')) {
      const response = await env.ASSETS.fetch(request);
      const canonical = PDF_CANONICAL.get(decodedPath);
      if (canonical && ['GET','HEAD'].includes(request.method) && [200,206,304].includes(response.status)) {
        const headers = new Headers(response.headers);
        headers.set('Link', `<${new URL(canonical, ORIGIN).href}>; rel="canonical"`);
        return new Response(response.body, {status:response.status,statusText:response.statusText,headers});
      }
      return response;
    }
    // The intentionally public alternate homepage must re-enter on the canonical
    // origin; never issue entry tokens or accept alternate-origin POSTs here.
    if (url.origin === 'https://todoroki.8njb5bzfbz.workers.dev' && request.method === 'GET' &&
        ['/api/tools/jp', '/api/tools/us', '/api/tools/equity'].includes(url.pathname)) {
      return new Response(null, {status:303,headers:{Location:ORIGIN+url.pathname,
        'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}});
    }
    if (url.origin !== ORIGIN) return json({ error: '本番サイトからアクセスしてください。' }, 403);
    const path = url.pathname;
    if (path === '/api/tools/us-equity') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
      const requestedLocale = url.searchParams.get('lang');
      const locale = ['en','es','pt','zh-Hans','zh-Hant'].includes(requestedLocale) ? requestedLocale : 'ja';
      const destination = new URL('https://todoroki-us-equity-lab.easysquid66.chatgpt.site/');
      if (locale !== 'ja') destination.searchParams.set('lang', locale);
      return new Response(null, { status: 303, headers: { Location: destination.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (path.startsWith('/api/tools/')) { try { return await toolGate(request, env, path); } catch { return json({error:'ツールの入場を確認できません。再度お試しください。'},503); } }
    if (!['/api/auth/request', '/api/auth/verify', '/api/auth/me', '/api/auth/logout'].includes(path)) return json({ error: 'Not found' }, 404);
    const method = path.endsWith('/me') ? 'GET' : 'POST';
    if (request.method !== method) return json({ error: 'Method not allowed' }, 405);
    if (method === 'POST' && request.headers.get('Origin') !== ORIGIN) return json({ error: 'アクセス元を確認できません。' }, 403);
    if (!env.DB || !env.RESEND_API_KEY || !env.EMAIL_FROM || !env.AUTH_SECRET || env.AUTH_SECRET.length < 40) return json({ error: 'ログイン設定を確認してください。' }, 503);
    try {
      const db = env.DB;
      if (path.endsWith('/me')) {
        const token = readCookie(request, SESSION);
        const member = /^[a-f0-9]{64}$/.test(token) ? await db.prepare(`SELECT members.id, members.email FROM sessions
          JOIN members ON members.id = sessions.member_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?`)
          .bind(await hash(token), now()).first() : null;
        return json({ member });
      }
      if (path.endsWith('/logout')) {
        const token = readCookie(request, SESSION);
        if (/^[a-f0-9]{64}$/.test(token)) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hash(token)).run();
        return json({ ok: true }, 200, [cookie(SESSION, '', 0), cookie(CHALLENGE, '', 0)]);
      }
      let input;
      try { input = await body(request); } catch { return json({ error: '入力内容を確認してください。' }, 400); }
      if (!input || typeof input !== 'object') return json({ error: '入力内容を確認してください。' }, 400);
      await db.prepare('CREATE TABLE IF NOT EXISTS auth_rate_limits (id TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at INTEGER NOT NULL)').run();
      await db.prepare('DELETE FROM auth_rate_limits WHERE expires_at <= ?').bind(now()).run();
      const ip = await sign(env.AUTH_SECRET, 'ip:' + (request.headers.get('CF-Connecting-IP') || 'unknown'));
      if (path.endsWith('/request')) {
        if (input.transferConsent !== true) return json({ error: '認証メールの外部送信について同意を確認してください。' }, 400);
        const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
        if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)) return json({ error: 'メールアドレスを確認してください。' }, 400);
        const address = await sign(env.AUTH_SECRET, 'email:' + email);
        if (!await limit(db, 'send-ip:' + ip, 600, 10) || !await limit(db, 'send-email:' + address, 60, 1) || !await limit(db, 'send-email-hour:' + address, 3600, 5) || !await limit(db, 'send-total', 86400, 80)) return json({ error: '送信回数の上限です。時間をおいてお試しください。' }, 429);
        await db.prepare('CREATE TABLE IF NOT EXISTS auth_transfer_consents (id TEXT PRIMARY KEY, email_hash TEXT NOT NULL, consented_at INTEGER NOT NULL, policy_version TEXT NOT NULL)').run();
        await db.prepare('DELETE FROM auth_transfer_consents WHERE consented_at < ?').bind(now() - 31536000).run();
        const id = random();
        let number;
        do { number = crypto.getRandomValues(new Uint32Array(1))[0]; } while (number >= 4294000000);
        const code = String(number % 1000000).padStart(6, '0');
        const time = now();
        await db.prepare('DELETE FROM login_challenges WHERE expires_at <= ?').bind(time).run();
        await db.prepare('INSERT INTO login_challenges (id, email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, ?, 0, ?)')
          .bind(id, email, await sign(env.AUTH_SECRET, id + ':' + code), time + 600, time).run();
        let sent;
        let mailDiagnostic = 'MAIL_NETWORK_ERROR';
        let mailStatus = null;
        let mailErrorType = null;
        try {
          sent = await fetch('https://api.resend.com/emails', {
            method: 'POST', signal: AbortSignal.timeout(15000),
            headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': id },
            body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], subject: 'TODOROKI ログイン認証コード',
              text: `TODOROKIの認証コードは ${code} です。\n有効期限は10分です。\nこのコードを他の人に教えないでください。\nお心当たりがなければ、このメールを破棄してください。` })
          });
          if (!sent.ok) {
            mailStatus = sent.status;
            mailDiagnostic = 'MAIL_HTTP_' + sent.status;
            // Only expose known error types, never raw responses, keys or email contents.
            const known = new Set(['validation_error', 'missing_api_key', 'invalid_api_key', 'restricted_api_key', 'invalid_access', 'rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded', 'application_error', 'internal_server_error']);
            try {
              const details = await sent.json();
              if (known.has(details.name)) mailErrorType = details.name;
            } catch {}
            throw new Error('mail');
          }
        } catch (mailError) {
          if (mailStatus === null) {
            if (mailError?.name === 'TimeoutError' || mailError?.name === 'AbortError') mailDiagnostic = 'MAIL_TIMEOUT';
            else if (mailError?.name === 'TypeError') mailDiagnostic = 'MAIL_REQUEST_ERROR';
          }
          console.error(JSON.stringify({ event: 'auth_mail_failed', code: mailDiagnostic, status: mailStatus, type: mailErrorType }));
          await db.prepare('DELETE FROM login_challenges WHERE id = ?').bind(id).run();
          return json({ error: 'メールを送信できませんでした。', code: mailDiagnostic, mail_status: mailStatus, mail_error_type: mailErrorType }, 502);
        }
        await db.prepare('INSERT INTO auth_transfer_consents (id, email_hash, consented_at, policy_version) VALUES (?, ?, ?, ?)')
          .bind(id, address, time, '2026-10-29').run();
        return json({ ok: true }, 200, [cookie(CHALLENGE, id, 600)]);
      }
      if (!await limit(db, 'verify-ip:' + ip, 600, 30)) return json({ error: '試行回数の上限です。時間をおいてお試しください。' }, 429);
      const id = readCookie(request, CHALLENGE);
      const code = typeof input.code === 'string' ? input.code.trim() : '';
      const invalid = () => json({ error: 'コードが違うか、有効期限・試行回数を超えています。再送信してください。' }, 400);
      if (!/^[a-f0-9]{64}$/.test(id) || !/^\d{6}$/.test(code)) return invalid();
      const attempt = await db.prepare(`UPDATE login_challenges SET attempts = attempts + 1
        WHERE id = ? AND consumed_at IS NULL AND expires_at > ? AND attempts < 5 RETURNING code_hash`)
        .bind(id, now()).first();
      const expected = await sign(env.AUTH_SECRET, id + ':' + code);
      if (!attempt || attempt.code_hash !== expected) return invalid();
      const claimed = await db.prepare(`UPDATE login_challenges SET consumed_at = ? WHERE id = ?
        AND consumed_at IS NULL AND expires_at > ? AND code_hash = ? RETURNING email`)
        .bind(now(), id, now(), expected).first();
      if (!claimed) return invalid();
      const token = random();
      await db.prepare('INSERT INTO members (id, email) VALUES (?, ?) ON CONFLICT(email) DO NOTHING')
        .bind(crypto.randomUUID(), claimed.email).run();
      await db.prepare(`INSERT INTO sessions (token_hash, member_id, expires_at)
        SELECT ?, id, ? FROM members WHERE email = ?`).bind(await hash(token), now() + 604800, claimed.email).run();
      await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()).run();
      return json({ ok: true }, 200, [cookie(SESSION, token, 604800), cookie(CHALLENGE, '', 0)]);
    } catch {
      return json({ error: '処理に失敗しました。しばらくしてから再度お試しください。' }, 500);
    }
  }
};


