"""Touch input regression via actual Worker/SQLite with an HTTP bridge. No physical keyboard emulation."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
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
  browser=pw.chromium.launch(executable_path=os.getenv('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox']);page=browser.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,reduced_motion='reduce',service_workers='block');page.set_default_timeout(10000);page.on('dialog',lambda d:d.accept())
  errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.set_content(html);page.add_style_tag(content=(public/'cactus-bundle.css').read_text());page.expose_function('realApi',bridge)
  page.evaluate('''async modules=>{
   const storage=new Map(Object.entries({'cactus-look':'glass','cactus-graphics':'hd','cactus-motion':'off','cactus-motion-sound':'off'}));
   const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),clear:()=>storage.clear()};Object.defineProperty(window,'localStorage',{value:store});Object.defineProperty(window,'sessionStorage',{value:store});
   if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>{const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;const h=Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}});
   const replace=history.replaceState.bind(history);history.replaceState=(state,title,url)=>url===undefined?replace(state,title):replace(state,title,'about:blank'+(String(url).includes('#')?'#'+String(url).split('#').slice(1).join('#'):''));
   location.hash='#home';window.fetch=async (url,options={})=>{const path=String(url);if(!path.startsWith('/api/'))return new Response('',{status:404});const r=await realApi({path,method:options.method||'GET',headers:options.headers||{},body:options.body});return new Response(r.body,{status:r.status,headers:r.headers});};
   window.WebSocket=class{constructor(){this.readyState=0;}close(){this.readyState=3;}};
   const map={imports:{}};for(const [name,source] of Object.entries(modules))map.imports[name]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));const script=document.createElement('script');script.type='importmap';script.textContent=JSON.stringify(map);document.head.append(script);await import('cactus/app.mjs');}''',modules)
  page.wait_for_selector('body.signed-in .page h1',timeout=12000)
  routes='home revisionCabinet revisions archive tasks messages messages/demo-v24-picker notifications payroll timesheet timecalendar salary payments month-closing accountable vacation summary directory departments library documents events tests inventory reports analytics integrations profile settings management roles access audit payroll-summary payroll-staff sessions maintenance diagnostics backups storage help hrarchive my-devices hr revision-new revision-reports transport announcements paperwork vacation-register document-templates tasks?tab=board tasks?tab=project tasks?tab=flow tasks?tab=template'.split()
  checked=0;fields=0;issues=[]
  selector='input:not([type]),input[type=text],input[type=search],input[type=tel],input[type=email],input[type=number],input[type=password],input[type=url],textarea,[contenteditable=true]'
  for route in routes:
   try:
    page.evaluate("""async route=>{const old=document.querySelector('#root').firstElementChild;if(location.hash==='#'+route)return;location.hash=route;const deadline=performance.now()+5000;while(old?.isConnected||document.querySelector('#root').getAttribute('aria-busy')==='true'){if(performance.now()>deadline)throw Error('route timeout');await new Promise(r=>setTimeout(r,20));}}""",route)
    page.wait_for_timeout(25)
    assert not page.locator('#error').count() or not page.locator('#error').first.inner_text().strip()
    candidates=page.locator('#root '+selector.replace(',',',#root '));count=candidates.count();tested=0
    for i in range(count):
     field=candidates.nth(i)
     if not field.is_visible() or not field.is_editable():continue
     if not field.evaluate('(x)=>!x.closest("[inert]")&&x.inputMode!=="none"'):continue
     # Focus via a real touch, not element.focus() or fill(). Do not modify business data.
     field.scroll_into_view_if_needed(timeout=1500)
     field.tap(timeout=1500)
     assert field.evaluate('(x)=>document.activeElement===x'),field.get_attribute('id') or field.get_attribute('name') or field.get_attribute('aria-label')
     fields+=1;tested+=1
     if tested>=3:break
    checked+=1;print('PASS',route,tested,flush=True)
   except Exception as e:issues.append((route,str(e)));print('ISSUE',route,str(e)[:160],flush=True)
  print('RESULT',checked,fields,json.dumps(issues,ensure_ascii=False),'JS_ERRORS',errors,flush=True)
  browser.close()
finally:
 fixture.terminate();fixture.wait(timeout=8)
