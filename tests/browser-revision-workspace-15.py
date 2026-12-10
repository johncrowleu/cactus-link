"""Revision workspace regression via Chromium and actual Worker/SQLite. Synthetic data only."""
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
 owner=login('owner');picker=login('picker');operator=login('operator');controller=login('controller')
 def api(path,cookie=owner,data=None):
  r=http.request('GET' if data is None else 'POST',origin+'/api'+path,headers={'Origin':origin,'Cookie':cookie},json=data,timeout=8)
  if not r.ok:raise RuntimeError(f'{r.status_code} {path}: {r.text}')
  return r.json()
 rid=api('/revisions/native',data={'title':'Проверка 26.12.15','warehouse':'Учебный склад','stock':{'reasons':['Найдено'],'statuses':['Годен']}})['id'];base='/revisions/'+rid;prep=base+'/prep'
 wid=api(prep+'/warehouse',data={'name':'Тестовый склад'})['id']
 api(prep+'/rows',data={'warehouse':wid,'version':api(prep)['version'],'rows':[{'no':i+1,'name':'Товар '+str(i+1),'expected':'10'} for i in range(20)]})
 price=api(base+'/prices');price_type=api(base+'/prices',data={'action':'type','name':'Закупочная','version':price['version']})
 api(base+'/prices',data={'action':'rows','version':price_type['version'],'rows':[{'name':'Найденная позиция QA','variant':'','values':{price_type['id']:'12.34'}}]})
 api(prep+'/begin',data={'roster':['demo-v24-owner','demo-v24-picker','demo-v24-operator','demo-v24-controller'],'participantRoles':{'demo-v24-owner':'leader','demo-v24-controller':'checker'},'version':api(prep)['version']})
 api(prep+'/generate',data={});api(base+'/start',data={})
 detail=api(base);sid=detail['sections'][0]['id'];row=api(base+'/native-stats')['worksheets']['rows'][0];slot='first' if row['worker_1']=='demo-v24-picker' else 'second';first=picker if slot=='first' else operator
 if slot=='second':
  f=api('/sections/'+sid+'?round=first',first);api('/sections/'+sid+'/submit',first,{'slot':'first','version':f['version'],'draftToken':f.get('draftToken'),'counts':{x['id']:'10' for x in f['items']},'extras':[]})
 assert api(base+'/found')['rows']==[]
 assert http.get(origin+'/api'+base+'/found',headers={'Cookie':picker}).status_code==403
 active_cookie=picker
 html=(public/'index.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html);html=html.replace(' data-link-boot','').replace('<head>','<head><base href="https://cactus.example/">')
 modules={}
 for f in public.rglob('*.mjs'):
  if 'pdf-runtime' in str(f) or f.name in ['app-fast.mjs','inventory-import.mjs','report-workbook.mjs']:continue
  name=str(f.relative_to(public));src=f.read_text()
  def imp(m):
   q,rel=m.group(1),m.group(2);target=posixpath.normpath(posixpath.join(posixpath.dirname(name),rel.split('?')[0]));return q+'cactus/'+target+q
  src=re.sub(r"(['\"])(\.{1,2}/[^'\"\s]+\.mjs(?:\?[^'\"\s]*)?)\1",imp,src);modules['cactus/'+name]=src
 def bridge(arg):
  headers={'Origin':origin,**arg.get('headers',{}),'Cookie':active_cookie}
  r=http.request(arg.get('method','GET'),origin+arg['path'],headers=headers,data=arg.get('body'),timeout=10)
  return {'status':r.status_code,'body':r.text,'headers':{'content-type':r.headers.get('content-type','application/json')}}
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.getenv('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  def open_page(width=390):
   page=browser.new_page(viewport={'width':width,'height':844},has_touch=width<999,is_mobile=width<999,reduced_motion='reduce',service_workers='block');page.set_default_timeout(10000);page.on('dialog',lambda d:d.accept())
   errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.set_content(html);page.add_style_tag(content=(public/'cactus-bundle.css').read_text());page.expose_function('realApi',bridge)
   page.evaluate('''async modules=>{
   const storage=new Map(Object.entries({'cactus-look':'glass','cactus-graphics':'hd','cactus-motion':'off','cactus-motion-sound':'off'}));
   const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),clear:()=>storage.clear(),key:i=>[...storage.keys()][i]??null,get length(){return storage.size;}};Object.defineProperty(window,'localStorage',{value:store});Object.defineProperty(window,'sessionStorage',{value:store});
   if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>{const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;const h=Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}});
   const replace=history.replaceState.bind(history);history.replaceState=(state,title,url)=>url===undefined?replace(state,title):replace(state,title,'about:blank'+(String(url).includes('#')?'#'+String(url).split('#').slice(1).join('#'):''));
   location.hash='#home';window.fetch=async (url,options={})=>{const path=String(url);if(!path.startsWith('/api/'))return new Response('',{status:404});const r=await realApi({path,method:options.method||'GET',headers:options.headers||{},body:options.body});return new Response(r.body,{status:r.status,headers:r.headers});};
   window.WebSocket=class{constructor(){this.readyState=0;}close(){this.readyState=3;}};
   const map={imports:{}};for(const [name,source] of Object.entries(modules))map.imports[name]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));const script=document.createElement('script');script.type='importmap';script.textContent=JSON.stringify(map);document.head.append(script);await import('cactus/app.mjs');}''',modules)
   return page,errors
  page,errors=open_page()
  p=page
  p.wait_for_selector('body.signed-in .page h1',timeout=12000)
  p.evaluate("location.hash='revisionCabinet'");p.wait_for_selector('.rv-cab-panel');assert not p.locator('#globalSearch').is_visible()
  p.evaluate('r=>location.hash=r','#s/'+sid+'?from=cabinet&round='+slot);fields=p.locator('[data-count]');fields.first.wait_for();assert not p.locator('#draft,#rvSheetDownload,#rvSheetImport').count()
  calc=p.locator('#calcOpen');expect(calc).to_be_visible();assert calc.evaluate('(x)=>getComputedStyle(x).position')=='fixed'
  box=calc.bounding_box();p.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)');p.wait_for_timeout(200);assert abs(calc.bounding_box()['y']-box['y'])<2
  calc.tap();expect(p.locator('#calcModal')).to_be_visible();p.locator('#calcClose').tap()
  for i in range(fields.count()):
   f=fields.nth(i);f.tap();assert f.evaluate('(x)=>document.activeElement===x&&!x.readOnly&&!x.disabled');f.fill('9' if slot=='second' and i<2 else '10')
  p.locator('#addExtra').tap();extra=p.locator('#extras .extras-row');extra.locator('input').nth(0).fill('Найденная позиция QA');extra.locator('input').nth(-1).fill('3');p.wait_for_function("document.querySelector('#status').textContent.includes('на сервере')");assert not p.locator('#rvDraftReview').is_visible()
  p.locator('#count [type=submit]').tap();p.wait_for_function("location.hash==='#revisionCabinet'");found=api(base+'/found')['rows'];assert any(x['name']=='Найденная позиция QA' and x['total']==3000 for x in found),found
  p.evaluate("location.hash='home'");p.wait_for_selector('#smartHome');expect(p.locator('#globalSearch')).to_be_visible();p.close();print('PASS: personal cabinet, fixed calculator, single-tap input, automatic save, submitted extras, search restored',flush=True)
  live_row=next(x for x in api(base+'/native-stats')['worksheets']['rows'] if x['id']==sid)
  next_slot='first' if not live_row['first_submitted'] else ('second' if not live_row['second_submitted'] else live_row['stage'])
  if next_slot in ('first','second'):
   next_employee=live_row['worker_1' if next_slot=='first' else 'worker_2'];next_cookie={'demo-v24-picker':picker,'demo-v24-operator':operator,'demo-v24-owner':owner}[next_employee]
  else:next_cookie=controller
  next_form=api('/sections/'+sid+('?round='+next_slot if next_slot in ('first','second') else ''),next_cookie)
  api('/sections/'+sid+'/draft',next_cookie,{'slot':next_slot,'version':next_form['version'],'draftToken':next_form.get('draftToken'),'cursor':next_form['items'][1]['id'],'counts':{x['id']:('10' if i<2 else '') for i,x in enumerate(next_form['items'])},'extras':[]})
  active_cookie=owner
  p,errors=open_page(1440);p.wait_for_selector('body.signed-in .page h1',timeout=12000);p.evaluate('r=>location.hash=r','#progress/'+rid);p.wait_for_selector('#rvWorksheetMonitor .rv-live-sheet');expect(p.locator('#rvFoundRows')).to_contain_text('Найденная позиция QA');expect(p.locator('#rvFoundPriceType')).to_have_value('закупочная');expect(p.locator('.rv-found-table')).to_contain_text('12,34');expect(p.locator('.rv-found-table')).to_contain_text('37,02');expect(p.locator('.rv-found-page-total')).to_contain_text('37,02');expect(p.locator('#rvWorksheetMonitor')).to_contain_text('1 круг');expect(p.locator('#rvWorksheetMonitor')).to_contain_text('2 круг');expect(p.locator('#globalSearch')).to_be_visible()
  expect(p.locator('#rvPositionGrid .rv-position-table')).to_be_visible();assert p.locator('#rvPositionGrid thead th').count()==13;assert p.locator('#rvPositionGrid tbody tr').count()==20;assert p.locator('#rvPositionGrid .rv-grid-draft').count()==2
  expected_current=next_form['items'][1]['name'];expect(p.locator('#rvWorksheetMonitor [data-active-work]')).to_contain_text(expected_current);expect(p.locator('#rvWorksheetMonitor [data-active-work]')).to_contain_text('Позиция 2');expect(p.locator('#rvWorksheetMonitor .rv-live-current')).to_contain_text('лист №1')
  tab_geometry=p.evaluate("()=>{const tabs=document.querySelector('#workspaceTabsHost'),search=document.querySelector('#globalSearch');return {inside:tabs.parentElement.tagName,old:document.querySelectorAll('.page .workspace-browser').length,tabsBottom:tabs.getBoundingClientRect().bottom,searchTop:search.getBoundingClientRect().top}}")
  assert tab_geometry['inside']=='HEADER' and tab_geometry['old']==0 and tab_geometry['tabsBottom']<=tab_geometry['searchTop']+1,tab_geometry
  p.screenshot(path=os.getenv('CACTUS_MONITOR_DESKTOP','/tmp/1220-monitor-desktop.png'),full_page=True)
  assert not p.locator('.workspace-tabs-inline a').filter(has_text=re.compile('^Мониторинг$')).count();p.locator('#rvAssignmentPanel > summary').click();p.wait_for_selector('#rvAssignmentHost .rv-worksheet');assert p.locator('#rvAssignmentHost .rv-worksheet').count()>0
  p.locator('#rvAssignmentPanel > summary').click();current_stage=api(base+'/native-stats')['worksheets']['rows'][0]['stage'];p.locator('#rvMonitorStage').select_option(current_stage);p.wait_for_selector('#rvWorksheetMonitor .rv-live-sheet');p.set_viewport_size({'width':390,'height':844});p.evaluate('window.scrollTo(0,0)');p.wait_for_timeout(250);assert p.locator('#rvWorksheetMonitor .rv-live-sheet').first.evaluate('(x)=>x.getBoundingClientRect().right<=innerWidth+2');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),p.evaluate('({scroll:document.documentElement.scrollWidth,viewport:innerWidth})');assert p.locator('#rvPositionGrid .rv-position-scroll').evaluate('(x)=>x.scrollWidth>x.clientWidth');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1');p.screenshot(path=os.getenv('CACTUS_MONITOR_MOBILE','/tmp/1220-monitor-mobile.png'),full_page=True);assert not errors,errors
  print('PASS: spreadsheet monitor, live employee position, global tabs, found items, embedded assignments, desktop/mobile layout',flush=True)
  next_form=api('/sections/'+sid+('?round='+next_slot if next_slot in ('first','second') else ''),next_cookie);api('/sections/'+sid+'/submit',next_cookie,{'slot':next_slot,'version':next_form['version'],'draftToken':next_form.get('draftToken'),'counts':{x['id']:('9' if next_slot=='second' and i<2 else '10') for i,x in enumerate(next_form['items'])},'extras':[]})
  f=api('/sections/'+sid,controller)
  if f['stage']=='check':api('/sections/'+sid+'/submit',controller,{'slot':'check','version':f['version'],'draftToken':f.get('draftToken'),'counts':{x['id']:('3' if x['name']=='Найденная позиция QA' else '10') for x in f['items']},'extras':[]})
  stock_item={'name':'Найденная позиция QA','variant':'','reason':'Найдено','status':'Годен','qty':'2'}
  f=api('/sections/'+sid,controller)
  if f['stage']=='arb':
    api('/sections/'+sid+'/submit',controller,{'slot':'arb','version':f['version'],'draftToken':f.get('draftToken'),'counts':{x['id']:('3' if x['name']=='Найденная позиция QA' else '10') for x in f['items']},'extras':[]})
  assert api('/sections/'+sid,owner)['stage']=='done'
  p.set_viewport_size({'width':1440,'height':900});p.evaluate("location.hash='home'");p.wait_for_selector('#smartHome');p.evaluate('r=>location.hash=r','#progress/'+rid);p.wait_for_selector('#rvPositionGrid .rv-grid-difference');assert p.locator('#rvPositionGrid tbody tr').count()==21;expect(p.locator('#rvPositionGrid .rv-grid-difference')).to_contain_text('Найденная позиция QA');expect(p.locator('#rvPositionGrid .rv-grid-difference')).to_contain_text('Вне списка');assert p.locator('#rvPositionGrid .rv-grid-difference .rv-grid-line').inner_text()=='21';assert p.locator('#rvPositionGrid tbody tr').first.locator('th').inner_text()=='1';expect(p.locator('#rvPositionGrid .rv-grid-difference .rv-grid-group')).to_have_text('Тестовый склад');p.locator('#rvGridDifferences').check();p.wait_for_function("document.querySelectorAll('#rvPositionGrid tbody tr').length===1");p.evaluate('window.scrollTo(0,0)');p.screenshot(path='/tmp/1220-results-desktop.png',full_page=True)
  p.set_viewport_size({'width':390,'height':844});p.evaluate('window.scrollTo(0,0)');p.wait_for_timeout(200);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1');p.screenshot(path='/tmp/1220-results-mobile.png',full_page=True)
  print('PASS: confirmed results, red discrepancy row, left section/warehouse, difference filter and mobile layout',flush=True)
  for who,cookie in [('demo-v24-picker',picker),('demo-v24-operator',operator)]:
   api(base+'/stock',cookie,{'rows':[stock_item] if who=='demo-v24-picker' else []})
  while not api(base)['stock']['done']:
   group=api(base)['stock']['groups'][0]
   api(base+'/stock-control',controller,{'number':group['number'],'stage':group['stage'],'rows':[stock_item]})
  print('PRE-CLOSE',api(base+'/native-integrity'),[(x['number'],x['stage']) for x in api(base)['sections']],api(base)['stock']['done'],flush=True)
  api(base+'/close',data={})
  report=api(base+'/unreceived-report');assert report['rows'][0]['cents']==1234 and report['rows'][0]['amount']=='2468',report
  p.set_viewport_size({'width':1440,'height':900});p.evaluate('r=>location.hash=r','#unreceived/'+rid);p.locator('.unreceived-table').wait_for();expect(p.locator('.unreceived-table')).to_contain_text('Найдено');expect(p.locator('.unreceived-table')).to_contain_text('12,34');expect(p.locator('.unreceived-table')).to_contain_text('24,68');expect(p.locator('.rv-report-money')).to_contain_text('24,68');p.screenshot(path=os.getenv('CACTUS_UNRECEIVED_DESKTOP','/tmp/1218-unreceived-desktop.png'),full_page=True)
  p.set_viewport_size({'width':390,'height':844});p.wait_for_timeout(250);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),p.evaluate('({scroll:document.documentElement.scrollWidth,viewport:innerWidth})');p.screenshot(path=os.getenv('CACTUS_UNRECEIVED_MOBILE','/tmp/1218-unreceived-mobile.png'),full_page=True);assert not errors,errors
  print('PASS: completed unreceived workflow, shared price, money report, desktop/mobile layout',flush=True)
  browser.close()
finally:
 fixture.terminate();fixture.wait(timeout=8)