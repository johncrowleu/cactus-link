"""Chromium with actual Worker/SQLite via Python HTTP bridge (synthetic data)."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, os, posixpath, re, subprocess, requests
root=Path(__file__).resolve().parents[1];public=root/'public'
fixture=subprocess.Popen(['node','tests/launch-http-fixture.mjs'],cwd=root,stdout=subprocess.PIPE,text=True)
routes='home revisionCabinet revisions archive tasks messages messages/demo-v24-picker notifications payroll timesheet timecalendar salary payments month-closing accountable vacation summary directory departments library documents events tests inventory reports analytics integrations profile settings management roles access audit payroll-summary payroll-staff sessions maintenance diagnostics backups storage help hrarchive my-devices hr revision-new revision-reports transport announcements paperwork vacation-register document-templates tasks?tab=board tasks?tab=project tasks?tab=flow tasks?tab=template'.split()
try:
 cfg=json.loads(fixture.stdout.readline());origin=cfg['origin'];http=requests.Session()
 def login(name):
  r=http.post(origin+'/api/login',json={'email':name,'password':cfg['password']},headers={'Origin':origin},timeout=8);r.raise_for_status();return r.headers['set-cookie'].split(';')[0]
 owner=login('owner');picker=login('picker')
 def api(path,cookie=owner,data=None):
  r=http.request('GET' if data is None else 'POST',origin+'/api'+path,headers={'Origin':origin,'Cookie':cookie},json=data,timeout=8);r.raise_for_status();return r.json()
 assert api('/chat/presence?peer=demo-v24-picker')['online'] is True
 assert api('/presence',picker)['ok'] is True
 html=(public/'index.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html);html=html.replace(' data-link-boot','').replace('<head>','<head><base href="https://cactus.example/">')
 modules={}
 for f in public.rglob('*.mjs'):
  if 'pdf-runtime' in str(f) or f.name in ['app-fast.mjs','inventory-import.mjs','report-workbook.mjs']:continue
  name=str(f.relative_to(public));src=f.read_text()
  def imp(m):
   q,rel=m.group(1),m.group(2);target=posixpath.normpath(posixpath.join(posixpath.dirname(name),rel.split('?')[0]));return q+'cactus/'+target+q
  src=re.sub(r"(['\"])(\.{1,2}/[^'\"\s]+\.mjs(?:\?[^'\"\s]*)?)\1",imp,src);modules['cactus/'+name]=src
 def bridge(arg):
  headers={'Origin':origin,**arg.get('headers',{}),'Cookie':owner}
  r=http.request(arg.get('method','GET'),origin+arg['path'],headers=headers,data=arg.get('body'),timeout=10)
  return {'status':r.status_code,'body':r.text,'headers':{'content-type':r.headers.get('content-type','application/json')}}
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.getenv('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox']);page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce',service_workers='block');page.set_default_timeout(5000)
  errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.set_content(html);page.add_style_tag(content=(public/'cactus-bundle.css').read_text());page.expose_function('realApi',bridge)
  page.evaluate('''async modules=>{
   const storage=new Map(Object.entries({'cactus-look':'glass','cactus-graphics':'hd','cactus-motion':'off','cactus-motion-sound':'off'}));
   const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),clear:()=>storage.clear()};Object.defineProperty(window,'localStorage',{value:store});Object.defineProperty(window,'sessionStorage',{value:store});
   if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>{const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;const h=Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}});
   const replace=history.replaceState.bind(history);history.replaceState=(state,title,url)=>url===undefined?replace(state,title):replace(state,title,'about:blank'+(String(url).includes('#')?'#'+String(url).split('#').slice(1).join('#'):''));
   location.hash='#home';window.fetch=async (url,options={})=>{const path=String(url);if(!path.startsWith('/api/'))return new Response('',{status:404});const r=await realApi({path,method:options.method||'GET',headers:options.headers||{},body:options.body});return new Response(r.body,{status:r.status,headers:r.headers});};
   window.WebSocket=class{constructor(){this.readyState=0;}close(){this.readyState=3;}};
   const map={imports:{}};for(const [name,source] of Object.entries(modules))map.imports[name]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));const script=document.createElement('script');script.type='importmap';script.textContent=JSON.stringify(map);document.head.append(script);await import('cactus/app.mjs');}''',modules)
  page.wait_for_selector('body.signed-in .page h1',timeout=9000)
  issues=[];checked=0;allroutes=[]
  for w in (1440,390):
   page.set_viewport_size({'width':w,'height':900})
   for route in routes:
    try:
     page.evaluate('''async route=>{const old=document.querySelector('#root').firstElementChild;if(location.hash==='#'+route)return;location.hash=route;const deadline=performance.now()+5000;while(old?.isConnected||document.querySelector('#root').getAttribute('aria-busy')==='true'){if(performance.now()>deadline)throw Error('route timeout');await new Promise(r=>setTimeout(r,20));}}''',route)
     page.wait_for_timeout(30)
     stats=page.evaluate('''()=>{let $=s=>document.querySelector(s),root=$('#root>.page');let errors=$('#error')?.textContent.trim();let heading=root?.querySelector('h1,h2')?.textContent;let overflow=document.documentElement.scrollWidth-innerWidth;
     const bad=[...root.querySelectorAll('button,a.btn,.cl-select-trigger')].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0&&n.scrollWidth>n.clientWidth+4&&!n.closest('table,[data-ui-scroll],.table-wrap,.chat-contact-rows')&&getComputedStyle(n).overflowX==='visible'}).map(n=>({label:n.textContent.trim().slice(0,55),cls:n.className,width:n.clientWidth,scroll:n.scrollWidth}));
     const panels=[...root.querySelectorAll('.panel:not(dialog)')].filter(n=>{const r=n.getBoundingClientRect();return r.width&&r.height&&r.right>innerWidth+2&&!n.closest('[data-ui-scroll],.table-wrap')&&!(()=>{for(let p=n.parentElement;p&&p!==root;p=p.parentElement){if(['auto','scroll'].includes(getComputedStyle(p).overflowX)&&p.scrollWidth>p.clientWidth)return true;}return false;})()}).map(n=>({cls:n.className,right:n.getBoundingClientRect().right}));return {heading,errors,overflow,bad,panels}}''')
     if stats['errors'] or not stats['heading'] or stats['overflow']>1 or stats['bad'] or stats['panels']:issues.append((w,route,stats))
     checked+=1;allroutes.append((w,route,stats['heading']));print('CHECK',w,route,stats['heading'], 'ISSUE' if issues and issues[-1][0:2]==(w,route) else '',flush=True)
     if route=='messages/demo-v24-picker':
      page.locator('#chatPresence').wait_for();page.wait_for_function("document.querySelector('#chatPresence').textContent==='В сети'");assert page.locator('#chatConnection').is_hidden()
      if w==1440:
       api('/logout',picker,{})
       state=api('/chat/presence?peer=demo-v24-picker');assert not state['online'] and state['last_seen']
       page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_function("document.querySelector('#chatPresence').textContent.includes('Был(а) в сети')")
       picker=login('picker')
    except Exception as e:issues.append((w,route,str(e)));print('ERROR',w,route,str(e)[:150],flush=True)
  browser.close()
 print('CHECKED',checked,'ISSUES',json.dumps(issues,ensure_ascii=False),'JS_ERRORS',errors,flush=True)
 output=os.getenv('CACTUS_AUDIT_OUTPUT')
 if output:Path(output).write_text(json.dumps({'checked':checked,'issues':issues,'routes':allroutes,'errors':errors},ensure_ascii=False,indent=2))
finally:
 fixture.terminate();fixture.wait(timeout=8)
