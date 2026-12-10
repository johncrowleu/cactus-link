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
  headers={'Origin':origin,**arg.get('headers',{}),'Cookie':picker}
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
  p=page
  p.wait_for_selector('body.signed-in .page h1',timeout=12000)
  p.evaluate("location.hash='revisionCabinet'");p.evaluate('r=>location.hash=r',p.locator('a[href^=\"#s/\"]').first.get_attribute('href',timeout=10000));fields=p.locator('[data-count]');fields.first.wait_for();assert not p.locator('#rvSheetDownload,#rvSheetImport,.rv-sheet-tools').count()
  for i in range(fields.count()):
   f=fields.nth(i);f.tap();assert f.evaluate('(x)=>document.activeElement===x&&!x.readOnly&&!x.disabled');assert f.get_attribute('inputmode')=='decimal';p.keyboard.type('10');expect(f).to_have_value('10')
  p.wait_for_function("document.querySelector('#status').textContent.includes('на сервере')");route=p.evaluate('location.hash');p.evaluate("location.hash='revisionCabinet'");p.locator('a[href^=\"#s/\"]').first.wait_for();p.evaluate('r=>location.hash=r',route);expect(p.locator('[data-count]').first).to_have_value('10');print('PASS: revision tap, numeric input, saved draft and reload; no Excel UI',flush=True)
  p.locator('#count [type=submit]').tap();p.wait_for_function("location.hash==='#revisionCabinet'");print('PASS: submitted revision',flush=True)
  p.evaluate("location.hash='messages/demo-v24-owner'");compose=p.locator('#compose textarea, #compose input[type=text]');compose.wait_for();compose.tap();assert compose.evaluate('(x)=>document.activeElement===x&&!x.readOnly');p.keyboard.type('mobile test');expect(compose).to_have_value('mobile test');print('PASS: touch chat compose',flush=True)
  p.evaluate("location.hash='home'");p.wait_for_selector('#smartHome');search=p.locator('#searchInput');search.tap();assert search.evaluate('(x)=>document.activeElement===x');p.keyboard.type('test');expect(search).to_have_value('test');print('PASS: global search',flush=True)
  source=(root/'public/revision-grid.mjs').read_text()+'\nwindow.bindRevisionGrid=bindRevisionGrid;'
  q=browser.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True);q.set_content('<table id="grid"><tr><td><input data-cell="0:0"></td><td><input data-cell="0:1"></td></tr></table>');q.add_script_tag(content=source,type='module');q.wait_for_function('typeof window.bindRevisionGrid==="function"');q.evaluate("window.ctrl=bindRevisionGrid(document.querySelector('#grid'),{selector:'[data-cell]',coords:x=>x.dataset.cell.split(':').map(Number),enterDirection:'right'})");x=q.locator('[data-cell="0:0"]');x.tap();assert x.evaluate('(x)=>document.activeElement===x&&!x.readOnly');q.keyboard.type('abc');expect(x).to_have_value('abc');q.keyboard.press('Enter');assert q.locator('[data-cell="0:1"]').evaluate('(x)=>document.activeElement===x&&!x.readOnly');q.evaluate('ctrl.reset()');assert x.is_editable();print('PASS: shared touch grid and Enter navigation',flush=True)
  browser.close()
finally:
 fixture.terminate();fixture.wait(timeout=8)
