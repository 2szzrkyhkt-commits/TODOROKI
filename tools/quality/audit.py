"""Read-only quality audit; never treats unavailable evidence as a pass."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,unquote,quote
from urllib.request import Request,urlopen,build_opener,HTTPRedirectHandler
from urllib.error import HTTPError,URLError
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from functools import partial
import ast,unicodedata,re
import argparse,hashlib,json,time,ssl,socket,subprocess,os,xml.etree.ElementTree as ET
from criteria import CRITERIA
from notification_policy import eligible
from issuer_source_policy import SOURCE_ATTRIBUTE,SOURCE_ROLE,is_issuer_source,source_key
ROOT=Path(__file__).resolve().parents[2]
BASE='https://todoroki-gold.com/'
AD_DOMAINS=('trafficgate.net','doubleclick.net','googlesyndication.com','googleadservices.com','a8.net','valuecommerce.com','moshimo.com')
def is_ad_url(url):
 host=(urlsplit(url).hostname or '').lower()
 return any(host==domain or host.endswith('.'+domain) for domain in AD_DOMAINS)

# Keep JPX distinct from the narrower issuer-source audit policy and EDINET.
JPX_SOURCE_HOSTS=('jpx.co.jp','tdnet.info','jpx-jquants.com','jquants.com','jpx.github.io')
def is_jpx_url(url):
 try:
  host=unicodedata.normalize('NFKC',unquote(urlsplit(url).hostname or '')).lower()
  host=host.translate(str.maketrans('。．｡','...')).rstrip('.')
  return any(host==domain or host.endswith('.'+domain) for domain in JPX_SOURCE_HOSTS)
 except ValueError:return False

class AuditSourcePolicyError(HTTPError):pass
class AuditRedirectHandler(HTTPRedirectHandler):
 def __init__(self,tagged_sources=()):
  super().__init__();self.tagged_sources=tagged_sources
 def redirect_request(self,req,fp,code,msg,headers,newurl):
  if is_jpx_url(newurl):raise AuditSourcePolicyError(req.full_url,403,'JPX group redirect excluded',headers,fp)
  if is_issuer_source(newurl,self.tagged_sources):raise AuditSourcePolicyError(req.full_url,403,'issuer source redirect excluded',headers,fp)
  if is_ad_url(newurl):raise HTTPError(newurl,403,'advertising redirect excluded',headers,fp)
  return super().redirect_request(req,fp,code,msg,headers,newurl)
AUDIT_OPENER=build_opener(AuditRedirectHandler()).open
class HTML(HTMLParser):
 def __init__(self,text):
  super().__init__();self.tags=[];self.feed(text)
 def handle_starttag(self,t,a):self.tags.append((t,dict(a)))
def request(url,opener=AUDIT_OPENER,sleep=time.sleep):
 if is_jpx_url(url):return dict(url=url,status=None,kind='inconclusive',reason='JPX group URL excluded; no request sent')
 if is_issuer_source(url):return dict(url=url,status=None,kind='inconclusive',reason='issuer source URL excluded; no request sent')
 if is_ad_url(url):return dict(url=url,status=None,kind='inconclusive',reason='advertising URL excluded; no request sent')
 attempts=[]
 for i in range(3):
  try:
   start=time.monotonic()
   with opener(Request(quote(url,safe=':/?&=%+#'),headers={'User-Agent':'TODOROKI-Quality-Audit/1.0'}),timeout=20) as r:
    body=r.read(8*1024*1024)
    return dict(url=url,final_url=r.url,status=r.status,seconds=round(time.monotonic()-start,3),headers={k:v for k,v in r.headers.items() if k.lower() in ('content-type','cache-control','content-security-policy','strict-transport-security','x-content-type-options')},sha256=hashlib.sha256(body).hexdigest(),pdf=body.startswith(b'%PDF-'),attempts=attempts)
  except AuditSourcePolicyError as e:
   e.close()
   return dict(url=url,status=None,kind='inconclusive',reason=e.reason+'; target not requested')
  except HTTPError as e:
   attempts.append({'status':e.code})
   if e.code not in (429,500,502,503,504):break
  except (URLError,TimeoutError,OSError) as e:attempts.append({'error':type(e).__name__})
  if i<2:sleep(2**i)
 return dict(url=url,attempts=attempts,status=attempts[-1].get('status'),kind='inconclusive' if attempts[-1].get('status') in (None,401,403,429) else 'http_failure')
def execution_metadata(environ=None):
 env=os.environ if environ is None else environ
 event=env.get('GITHUB_EVENT_NAME','')
 if event not in {'schedule','push','pull_request','workflow_dispatch','deployment_status'}:event='unknown'
 def number(key):
  value=env.get(key,'')
  return value if re.fullmatch(r'[0-9]{1,24}',value) else None
 return {'event':event,'run_id':number('GITHUB_RUN_ID'),'run_attempt':number('GITHUB_RUN_ATTEMPT')}
def fingerprint(x):return hashlib.sha256(json.dumps(x,sort_keys=True,ensure_ascii=False).encode()).hexdigest()[:24]
# These criteria contain owned public probes. Keep a continuing 5xx for one
# exact URL/criterion stable as upstream status and retry envelopes change.
FIRST_PARTY_5XX_CRITERIA=frozenset(('TQ01','TQ02','TQ03','TQ06','TQ18'))
def stable_firstparty_5xx(criterion,detail):
 if not isinstance(criterion,str) or criterion not in FIRST_PARTY_5XX_CRITERIA or not isinstance(detail,dict) or detail.get('kind')!='http_failure':
  return None
 status=detail.get('status');url=detail.get('url')
 if type(status) is not int or not 500<=status<=599 or not isinstance(url,str):return None
 try:parsed=urlsplit(url)
 except ValueError:return None
 if parsed.scheme!='https' or parsed.netloc!=urlsplit(BASE).netloc or parsed.fragment:return None
 return fingerprint([criterion,{'kind':'first-party-http-5xx','url':url}])
def finding_fingerprint(criterion,detail):
 return stable_firstparty_5xx(criterion,detail) or fingerprint([criterion,detail])

def inconclusive_evidence(value):
 if isinstance(value,dict):return value.get('kind')=='inconclusive' or bool(value.get('inconclusive')) or any(inconclusive_evidence(v) for v in value.values())
 if isinstance(value,list):return any(inconclusive_evidence(v) for v in value)
 return False
def exact_url_recovery(row,url,at):
 # A sibling failure or unavailable response is not evidence about this URL.
 # Require a fresh direct 2xx observation, and reject conflicting observations.
 if row.get('last_run')!=at:return False
 evidence=row.get('evidence',[])
 observed=[e for e in evidence if isinstance(e,dict) and e.get('url')==url]
 return bool(observed) and all(
  type(e.get('status')) is int and 200<=e['status']<=299 and e.get('final_url')==url
  and not e.get('kind') and not inconclusive_evidence(e)
  for e in observed
 )

def resolution_state(prior,current,rows,at):
 # Older saved ledgers used the full attempt envelope as a fingerprint.
 # Normalize only the same narrow class so a continuing incident does not
 # reopen on rollout. A definite-current finding takes precedence.
 previous=prior or {};old={}
 for bucket in ('unverified_findings','findings'):
  for key,finding in previous.get(bucket,{}).items():
   identity=stable_firstparty_5xx(finding['id'],finding.get('detail')) or key
   old[identity]=finding
 resolved=[];unverified={}
 for key,finding in old.items():
  if key in current:continue
  row=rows.get(finding['id'],{})
  if stable_firstparty_5xx(finding['id'],finding.get('detail')):
   verified=exact_url_recovery(row,finding['detail']['url'],at)
  else:
   verified=row.get('last_run')==at and row.get('result') in ('完了','一部完了') and not row.get('errors') and not inconclusive_evidence(row.get('evidence'))
  if verified:resolved.append(key)
  else:unverified[key]=finding
 return old,resolved,unverified
def resolve(page,url):
 u=urlsplit(urljoin(BASE+page.relative_to(ROOT).as_posix(),url))
 if u.netloc!=urlsplit(BASE).netloc:return None,u
 path=ROOT/unquote(u.path).lstrip('/')
 if path.is_dir():path=path/'index.html'
 if not path.exists() and not path.suffix:path=path.with_suffix('.html')
 if not path.exists():
  key=unicodedata.normalize('NFC',str(path))
  path=next((x for x in ROOT.rglob('*') if unicodedata.normalize('NFC',str(x))==key),path)
 return path,u
# The command centre is served by its own loopback handler. Only the two
# asset tags on that exact page use its root; public links keep their origin.
DASHBOARD = 'tools/tacs/dashboard.html'
DASHBOARD_ASSETS = {
 '/ui.css': ('link', 'href', 'ui.css', 'text/css'),
 '/ui.js': ('script', 'src', 'ui.js', 'text/javascript'),
}

def dashboard_asset(tag,attrs):
 for route,(kind,attr,_,_) in DASHBOARD_ASSETS.items():
  if tag==kind and attrs.get(attr)==route:
   if tag=='link' and 'stylesheet' not in (attrs.get('rel') or '').lower().split():continue
   return route
 return None

def check_dashboard(page,tags,errors):
 # Read the literal table without importing the private server or running it.
 try:
  module=ast.parse(page.with_name('server.py').read_text(encoding='utf-8'))
  assignment,=[n for n in module.body if isinstance(n,ast.Assign)
               and any(isinstance(t,ast.Name) and t.id=='ASSETS' for t in n.targets)]
  routes=ast.literal_eval(assignment.value)
  if not isinstance(routes,dict):raise ValueError
 except (OSError,SyntaxError,ValueError,TypeError):
  routes={}
  errors.append([DASHBOARD,'unreadable local asset map'])
 counts=Counter(dashboard_asset(t,a) for t,a in tags)
 evidence=[]
 for route,(_,_,name,mime) in DASHBOARD_ASSETS.items():
  asset=page.with_name(name)
  valid_map=(routes.get('/')==(page.name,'text/html') and routes.get(route)==(name,mime))
  try:
   valid_file=not asset.is_symlink() and asset.is_file() and asset.stat().st_size>0
  except OSError:
   valid_file=False
  evidence.append({'scope':'TACS local source','route':route,'references':counts[route],
                   'mapped':valid_map,'nonempty_file':valid_file})
  if counts[route]!=1 or not valid_map or not valid_file:
   errors.append([DASHBOARD,route,'local asset mismatch'])
 return evidence

def run(mode,out,previous=None,live=True):
 now=datetime.now(timezone.utc).isoformat(); rows={c['id']:{**c,'result':'未確認','last_run':None,'errors':[],'evidence':[],'repair_status':'未着手','retest':None} for c in CRITERIA}
 prior=json.loads(Path(previous).read_text()) if previous and Path(previous).exists() else None
 if prior:
  for old in prior['items']:
   if old['id'] in rows:rows[old['id']].update({k:old[k] for k in ('result','last_run','errors','evidence','repair_status','retest')})
 def result(i,errors,evidence,partial=False):
  row=rows[f'TQ{i:02}'];old=row['result'];row.update(result=('未完了' if errors else '一部完了' if partial else '完了'),last_run=now,errors=errors,evidence=evidence,retest={'previous':old,'at':now})
 pages={p:HTML(p.read_text()) for p in ROOT.rglob('*.html') if not any(s in p.parts for s in ('.git','node_modules','quality-results'))}
 if mode!='hourly':
  problems={i:[] for i in (8,9,10,11,15,16,17,18,19,21,22,23,24,27,35,50,51)}
  local_evidence=[]
  titles={};canonical={};links=set();ext=set();excluded_ads=set();excluded_jpx=set();tagged_sources=set();pdfs={};counts=Counter()
  for p,d in pages.items():
   rel=p.relative_to(ROOT).as_posix();text=p.read_text();tags=d.tags
   if rel==DASHBOARD:local_evidence=check_dashboard(p,tags,problems[18])
   noindex=any(t=='meta' and a.get('name')=='robots' and 'noindex' in a.get('content','') for t,a in tags)
   if not __import__('re').search(r'<title[^>]*>\s*[^<\s]',text,__import__('re').I):problems[8].append([rel,'empty title'])
   for block in __import__('re').findall(r'<script[^>]*type=[\"\']application/ld\+json[\"\'][^>]*>(.*?)</script>',text,__import__('re').S|__import__('re').I):
    try:
     value=json.loads(block)
     if not isinstance(value,(dict,list)):problems[19].append([rel,'invalid JSON-LD root'])
    except json.JSONDecodeError:problems[19].append([rel,'invalid JSON-LD'])
   if noindex and any(t=='link' and a.get('rel')=='canonical' for t,a in tags):counts['noindex_with_canonical']+=1
   for i,t,attr,value in [(8,'title',None,None),(9,'meta','name','description'),(10,'link','rel','canonical')]:
    found=[a for tag,a in tags if tag==t and (attr is None or a.get(attr)==value)]
    if not noindex and len(found)!=1:problems[i].append([rel,'expected one tag',len(found)])
    if found and attr and not (found[0].get('content') or found[0].get('href')):problems[i].append([rel,'empty value'])
   for tag,a in tags:
    if tag=='link' and a.get('rel')=='canonical':
     target,u=resolve(p,a.get('href',''));canonical.setdefault(a.get('href',''),[]).append(rel)
     if target!=p:problems[10].append([rel,'canonical target mismatch',a.get('href')])
    if a.get('hreflang'):
     target,u=resolve(p,a.get('href',''))
     if target is not None and not target.exists():problems[11].append([rel,'missing language target',a.get('href')])
    if tag=='img' and 'alt' not in a:problems[50].append([rel,a.get('src')])
    if tag in ('input','select','textarea') and a.get('type') not in ('hidden','submit','button'):
     if not (a.get('aria-label') or a.get('aria-labelledby') or any(t=='label' and z.get('for')==a.get('id') and a.get('id') for t,z in tags)):problems[51].append([rel,a.get('id'),'requires browser verification of wrapping label'])
    if rel==DASHBOARD and dashboard_asset(tag,a):continue
    url=a.get('href') or a.get('src')
    if not url or urlsplit(url).scheme in ('mailto','tel','javascript','data'):continue
    target,u=resolve(p,url)
    if target is None:
     external=u._replace(fragment='').geturl()
     if is_jpx_url(external):excluded_jpx.add(external)
     elif 'sponsored' in a.get('rel','').lower().split() or is_ad_url(external):excluded_ads.add(external)
     else:
      ext.add(external)
      if a.get(SOURCE_ATTRIBUTE,'').strip().lower()==SOURCE_ROLE:tagged_sources.add(source_key(external))
     continue
    links.add(u._replace(fragment='').geturl())
    if u.path.startswith('/api/'):continue
    if not target.exists():problems[18].append([rel,url])
    elif u.fragment and target in pages and unquote(u.fragment) not in {a.get('id') for t,a in pages[target].tags}:problems[21].append([rel,url])
   scripts=[a['src'] for t,a in tags if t=='script' and a.get('src')]
   problems[27].extend([rel,s] for s,n in Counter(scripts).items() if n>1)
   heads=[int(t[1]) for t,a in tags if len(t)==2 and t[0]=='h' and t[1].isdigit()]
   if not noindex and heads.count(1)!=1:problems[16].append([rel,'h1 count',heads.count(1)])
   if any(b>a+1 for a,b in zip(heads,heads[1:])):problems[16].append([rel,'heading level jump'])
   ids=[a['id'] for t,a in tags if a.get('id')]
   problems[17].extend([rel,'duplicate id',s] for s,n in Counter(ids).items() if n>1)
  for url,rels in canonical.items():
   if len(rels)>1:problems[17].append(['duplicate canonical',url,rels])
  for i in (8,9,10,11,16,17,18,19,21,27,50,51):result(i,[] if i==51 else problems[i],[{'html_count':len(pages),'scope':'static source across all languages','review_candidates':problems[i] if i==51 else []}],partial=True)
  for i,file in ((12,'robots.txt'),(13,'sitemap.xml'),(14,'sitemap-pdfs.xml')):
   errors=[];p=ROOT/file
   if not p.exists():errors.append('missing file')
   elif file.endswith('.xml'):
    try:
     urls=[e.text for e in ET.fromstring(p.read_text()).iter() if e.tag.endswith('}loc')]
     for url in urls:
      target,u=resolve(ROOT/'index.html',url);links.add(url)
      if target is not None and not target.exists():errors.append(url)
    except ET.ParseError as e:errors.append(str(e))
   result(i,errors,[file],partial=True)
  catalog=json.loads((ROOT/'assets/pdf-catalog.json').read_text())
  redirect_file=Path(__file__).with_name('redirects.json')
  redirects=json.loads(redirect_file.read_text())
  missing=[u for u in catalog if not resolve(ROOT/'index.html',redirects.get(u,u))[0].is_file()]
  result(23,missing,[{'catalog_entries':len(catalog),'intentional_retirements':redirects}],partial=True)
  for p in (ROOT/'pdf').rglob('*.pdf'):
   data=p.read_bytes();pdfs.setdefault(hashlib.sha256(data).hexdigest(),[]).append(p.relative_to(ROOT).as_posix())
   if not data.startswith(b'%PDF-'):problems[22].append(str(p.relative_to(ROOT)))
  result(22,problems[22],[{'pdf_files':sum(map(len,pdfs.values()))}],partial=True)
  result(25,[],[{'duplicate_pdf_groups':[v for v in pdfs.values() if len(v)>1]}],partial=True)
  if live and mode in ('daily','weekly','monthly','all'):
   ext-=excluded_ads
   # A marked URL is excluded even if a second, unmarked link or sitemap lists it.
   excluded_issuer={u for u in links|ext if is_issuer_source(u,tagged_sources)}
   ext-=excluded_issuer;links-=excluded_issuer
   probe=request
   if tagged_sources:
    probe=partial(request,opener=build_opener(AuditRedirectHandler(frozenset(tagged_sources))).open)
   with ThreadPoolExecutor(max_workers=4) as pool:network=list(pool.map(probe,sorted(links|ext)))
   for i,scope in ((18,links),(20,ext)):
    data=[x for x in network if x['url'] in scope];errors=[x for x in data if x.get('kind')=='http_failure']
    result(i,(rows['TQ18']['errors'] if i==18 else [])+errors,data,partial=any(x.get('kind')=='inconclusive' for x in data) or (i==20 and bool(excluded_ads or excluded_jpx or excluded_issuer)))
    if i==20 and excluded_jpx:rows['TQ20']['evidence'].append({'excluded_jpx_source_count':len(excluded_jpx),'method':'source policy; no request sent for excluded targets'})
    if i==20 and excluded_ads:rows['TQ20']['evidence'].append({'excluded_advertising_urls':sorted(excluded_ads),'method':'no network requests; advertising delivery remains unverified'})
   issuer_evidence={'excluded_issuer_source_count':len(excluded_issuer),'method':'no requests to excluded issuer sources; other third-party destinations not classified for source rights'}
   if excluded_issuer:issuer_evidence['kind']='inconclusive'
   rows['TQ20']['evidence'].append(issuer_evidence)
  rows['TQ18']['evidence'].extend(local_evidence)
 if live:
  urls=[BASE,BASE+'boki1',BASE+'pdf-library',BASE+'en/',BASE+'es/',BASE+'pt/',BASE+'zh-Hans/',BASE+'zh-Hant/',BASE+'api/privacy/region']
  network=[request(u) for u in urls]
  for i,data in ((1,network[:1]),(2,network[1:-1]),(3,network),(4,network),(6,network[-1:]),(7,network)):
   errors=[x for x in data if x.get('kind')=='http_failure']
   if i==7:errors=[x for x in data if x.get('seconds',0)>10]
   result(i,errors,data,partial=any('kind' in x for x in data))
   if all(x.get('kind')=='inconclusive' for x in data):rows[f'TQ{i:02}']['result']='未確認'
 from supplemental import inspect_source
 if mode!='hourly':
  for i,data in inspect_source(ROOT).items():result(i,data['errors'],data['evidence'],partial=True)
 consent=Path(out)/'consent.json'
 if consent.exists():
  for i,data in json.loads(consent.read_text()).items():result(int(i),data['errors'],data['evidence'],partial=True)
 restore=Path(out)/'source-restore.json'
 if restore.exists():
  for i in (60,61):result(i,[],[json.loads(restore.read_text())],partial=True)
 security=Path(out)/'security.json'
 if security.exists():
  for i,data in json.loads(security.read_text()).items():result(int(i),data['errors'],data['evidence'],partial=True)
 browser=Path(out)/'browser.json'
 if browser.exists():
  for key,data in json.loads(browser.read_text()).items():
   result(int(key),data['errors'],data['evidence'],partial=True)
   if data['evidence'] and all('inconclusive' in e for e in data['evidence']):rows[f'TQ{int(key):02}']['result']='未確認'
 # Public 3-state classification does not promote partial checks to complete.
 for row in rows.values():
  row['classification']='完了' if row['result']=='完了' else '未完了' if row['errors'] or int(row['id'][2:]) not in {11,19,22,25,37,38,40,42,44,45,52,53,54,56,59,60,61,62} else '手動確認が必要'
  row['manual_method']='管理者が実機・本番設定・内容を確認し、日時と証跡を記録。原典照合、認証メール受信、広告配信、D1復元は自動成功扱いにしない' if row['classification']=='手動確認が必要' else None
 # A full 62-row ledger always exists; unimplemented/manual checks remain unknown.
 items=list(rows.values());current={finding_fingerprint(x['id'],e):{'id':x['id'],'detail':e} for x in items for e in x['errors']}
 old,resolved,unverified=resolution_state(prior,current,rows,now)
 new={k:v for k,v in current.items() if k not in old}
 modes=dict(prior.get('completed_modes',{}) if prior else {})
 if mode!='hourly':
  modes['daily']=now
 if mode in ('weekly','monthly'):modes['weekly']=now
 if mode=='monthly':modes['monthly']=now
 execution=execution_metadata()
 scheduled={'at':now,**execution} if execution['event']=='schedule' else (prior or {}).get('last_scheduled_audit')
 report={'execution':execution,'last_scheduled_audit':scheduled,'completed_modes':modes,'schema':1,'criteria_status':'provisional-original-missing','at':now,'timezone':'Asia/Tokyo','mode':mode,'source_commit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'items':items,'counts':dict(Counter(x['result'] for x in items)),'findings':current,'new_findings':new,'unverified_findings':unverified,'resolved':resolved,'notification_candidates':{k:v for k,v in new.items() if eligible(v)},'limitations':['No original checklist; no real iPhone test','Unimplemented checks remain unknown; no claim of complete automation']}
 out=Path(out);out.mkdir(parents=True,exist_ok=True);(out/'latest.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
 (out/'summary.md').write_text('# TODOROKI 暫定62項目監査\n\n'+now+'\n\n起動理由：'+execution['event']+' / run '+str(execution['run_id'] or '未確認')+'（ジョブ成功は実行履歴で別途確認）\n\n既知障害の復旧未確認：'+str(len(unverified))+'件（取得不能・未実行は復旧に数えない）\n\n|ID|項目|判定|最終実行|\n|---|---|---|---|\n'+''.join(f"|{x['id']}|{x['name']}|{x['classification']}（{x['result']}）|{x['last_run'] or '未実行'}|\n" for x in items))
 print(json.dumps(report['counts'],ensure_ascii=False));return report
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--mode',default='daily',choices=['hourly','daily','weekly','monthly','all']);p.add_argument('--out',default='quality-results');p.add_argument('--previous');p.add_argument('--offline',action='store_true');a=p.parse_args();run(a.mode,a.out,a.previous,not a.offline)
