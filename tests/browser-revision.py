"""Chromium smoke test against real UI modules and a deterministic fake revision API.
No network or Cloudflare credentials required. Server CAS is tested separately in Node.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
import json, mimetypes, os, copy, base64, re, posixpath, io
from openpyxl import Workbook, load_workbook
root=Path(__file__).resolve().parents[1]/'public'
sid='11111111-1111-4111-8111-111111111111'
rid='22222222-2222-4222-8222-222222222222'
user={'id':'worker','name':'Тестовый сотрудник','role':'employee','theme':'glass','canChat':True}

def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
# The execution sandbox blocks browser navigation. Use real module code, a
# test fetch bridge and a storage double carried across page instances.
mock=r'''({sid,storage})=>{let map=new Map(Object.entries(storage));const local={get length(){return map.size},key:i=>Array.from(map.keys())[i]??null,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};Object.defineProperty(window,'localStorage',{value:local});Object.defineProperty(window,'sessionStorage',{value:{length:0,key:()=>null,getItem:()=>null,setItem:()=>{},removeItem:()=>{}}});window.storageDump=()=>Object.fromEntries(map);if(!crypto.randomUUID)crypto.randomUUID=()=>String(Math.random()).slice(2);window.fetch=async(path,opts)=>{const r=await window.fakeAPI(String(path),opts?.body??null);if(r.drop)throw TypeError('Failed to fetch');if(r.raw)return new Response(Uint8Array.from(atob(r.raw),c=>c.charCodeAt(0)),{status:r.status,headers:r.headers});return new Response(JSON.stringify(r.data),{status:r.status,headers:{'Content-Type':'application/json'}})};window.confirm=()=>true;const RealURL=window.URL;window.URL=class extends RealURL{constructor(value,base){super(value,String(base).startsWith('about:blank')?'https://cactus.example/':base)}};location.hash='s/'+sid;}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width,theme in [(375,'night'),(768,'mint'),(1024,'ocean'),(1440,'dusk'),(1440,'glass')]:
  user['role']='employee';user['theme']=theme
  state={'draft':None,'token':None,'seq':0,'drop':False,'saved':None,'monitorQueries':[],'stockVersion':1,'stockSaved':None,'integrityChecks':0,'reportRequests':0}
  ctx=browser.new_context(viewport={'width':width,'height':900},service_workers='block',reduced_motion='reduce')
  def api(path,body):
   parts=urlsplit(path);query=parse_qs(parts.query);path=parts.path.removeprefix('/api');data={};status=200
   if path=='/me':data={'user':user}
   elif path=='/bootstrap':data={'user':user,'notifications':{'items':[],'unread':0},'quizzes':{'assigned':[]},'profile':{}}
   elif path=='/sections/'+sid:
    data={'id':sid,'revision_id':rid,'slot':'first','version':8,'number':1,'group_name':'Основной склад','crew':1,'stage':'count','canWrite':state['saved'] is None,'waiting':False,'addressEnabled':True,'items':[{'id':'item1','name':'Коробка','variant':'S','address':'А-01'},{'id':'item2','name':'Товар','variant':'L','address':'Б-02'}],'draft':state['draft'],'draftToken':state['token'],'saved':state['saved']}
   elif path in ['/sections/'+sid+'/draft','/sections/'+sid+'/submit']:
    if state['drop']:return {'drop':True}
    v=json.loads(body);payload={'counts':{k:{'raw':raw.strip(),'total':None} for k,raw in v['counts'].items() if raw.strip()},'extras':[{'name':x['name'].strip(),'variant':x['variant'].strip(),'address':x.get('address','').strip(),'total':None,'raw':x['qty'].strip()} for x in v['extras']]}
    if v.get('draftToken')!=state['token']:
     if path.endswith('/draft') and payload==state['draft']:data={'ok':True,'draftToken':state['token'],'draft':payload,'duplicate':True}
     else:status=409;data={'error':'Черновик изменён в другой вкладке или на другом устройстве.'}
    elif path.endswith('/submit'):
     state['saved']=payload;data={'ok':True,'stage':'count'}
    else:
     state['seq']+=1;state['token']='t'+str(state['seq']);state['draft']=payload;data={'ok':True,'draftToken':state['token'],'draft':payload}
   elif path=='/revisions':data=[{'id':rid if i==0 else 'revision-'+str(i),'name':('Основная ревизия' if i==0 else 'Ревизия '+str(i+1)),'warehouse':'Склад '+str(i%4+1),'state':['active','draft','closed'][i%3],'done':i%8,'sections':8} for i in range(120)]
   elif path in ['/revisions/'+rid+'/native-stats','/revisions/'+rid+'/progress']:
    state['monitorQueries'].append(dict(query));stage=query.get('stage',['all'])[0]
    monitor_rows=[{'id':sid,'number':1,'stage':'count','group_name':'Основной склад','first_name':'Руководитель склада','second_name':'Борис Петров','checker_name':None,'first_actor':'manager','first_actor_name':'Руководитель склада','second_actor':None,'second_actor_name':None,'check_actor':None,'check_actor_name':None,'arb_actor':None,'arb_actor_name':None,'first_submitted':None,'second_submitted':None,'check_submitted':None,'arb_submitted':None,'crew_1':1,'crew_2':2,'check_crew':None,'total':2,'first_total':2,'first_entered':1,'first_current':{'id':'item2','name':'Товар','variant':'L','address':'Б-02','index':2,'total':2},'second_entered':0,'check_entered':0,'arb_entered':0,'round_discrepancies':0,'final_differences':0},{'id':'sheet-check','number':2,'stage':'check','group_name':'Общий склад · Резерв','first_name':'Анна Иванова','second_name':'Борис Петров','checker_name':'Старший смены','first_actor':'a','first_actor_name':'Анна Иванова','second_actor':'b','second_actor_name':'Борис Петров','check_actor':None,'check_actor_name':None,'arb_actor':None,'arb_actor_name':None,'first_submitted':'2026-11-24T09:00:00Z','second_submitted':'2026-11-24T09:03:00Z','check_submitted':None,'arb_submitted':None,'crew_1':1,'crew_2':2,'check_crew':4,'total':2,'first_entered':2,'second_entered':2,'check_entered':1,'arb_entered':0,'round_discrepancies':1,'final_differences':0}]
    visible=[x for x in monitor_rows if stage=='all' or x['stage']==stage]
    grid=[{'item_key':'item1','section_id':sid,'number':1,'stage':'count','warehouse':'Основной склад','name':'Коробка','variant':'S','address':'А-01','outside':0,'line_number':1,'expected':2000,'first':None,'second':None,'checked':None,'arbitration':None,'fact':None,'first_draft':'3','second_draft':None,'check_draft':None,'arb_draft':None,'first_saved':0,'second_saved':0,'check_saved':0,'arb_saved':0,'difference':None},{'item_key':'item2','section_id':'sheet-check','number':2,'stage':'check','warehouse':'Общий склад · Резерв','name':'Товар с недостачей','variant':'XL','address':'Б-02','outside':0,'line_number':2,'expected':5000,'first':7000,'second':5000,'checked':None,'arbitration':None,'fact':None,'first_draft':None,'second_draft':None,'check_draft':'5','arb_draft':None,'first_saved':1,'second_saved':1,'check_saved':0,'arb_saved':0,'difference':-2000},{'item_key':'outside','section_id':'sheet-check','number':2,'stage':'check','warehouse':'Общий склад · Резерв','name':'Найденный товар','variant':'','address':'','outside':1,'line_number':3,'expected':0,'first':0,'second':1000,'checked':None,'arbitration':None,'fact':None,'first_draft':None,'second_draft':None,'check_draft':None,'arb_draft':None,'first_saved':1,'second_saved':1,'check_saved':0,'arb_saved':0,'difference':1000}]
    visible_grid=[x for x in grid if (stage=='all' or x['stage']==stage) and (query.get('gridDifferences')!=['1'] or x['difference'] is not None)]
    data={'native':True,'name':'Основная ревизия','warehouse':'Склад 1','state':'active','manages':True,'addressEnabled':False,'stages':{'count':1,'check':1,'arb':0,'done':0},'rounds':[{'slot':'first','sheets':1,'positions':2,'units':3000},{'slot':'second','sheets':1,'positions':2,'units':5000}],'groups':[{'name':'Основной склад','sheets':2,'done':0,'checks':1,'arb':0}],'metrics':{'positions':0,'units':0,'plus_units':0,'minus_units':0},'staff':[],'possible':None,'stock':None,'worksheets':{'rows':visible,'total':len(visible),'page':int(query.get('page',['0'])[0]),'stage':stage},'positionGrid':{'rows':visible_grid,'next':None,'differences':len(visible_grid)},'timing':{'started':'2026-11-24T08:00:00Z','finished':None},'totalSheets':2,'totalDone':0,'sourcePositions':4,'warehouses':2}
   elif path=='/revisions/'+rid+'/native-integrity':
    state['integrityChecks']+=1;data={'ok':True,'completed':2,'sections':2}
   elif path=='/revisions/'+rid+'/report':
    state['reportRequests']+=1
    book=Workbook();book.remove(book.active)
    history=book.create_sheet('Ход ревизии');history.append(['Ревизия','Подразделение','Начало','Завершение']);history.append(['Основная ревизия','Склад 1','2026-11-24T08:00:00Z','2026-11-24T10:00:00Z'])
    actors=book.create_sheet('Исполнители');actors.append(['Участок','Склад / группа','Этап','Бригада','Фактический исполнитель','Сдано'])
    for i in range(65):actors.append([i+1,'Основной склад','Проверка',i+1,'Исполнитель после 60' if i==64 else 'Сотрудник '+str(i+1),'2026-11-24T09:00:00Z'])
    output=io.BytesIO();book.save(output)
    return {'status':200,'raw':base64.b64encode(output.getvalue()).decode(),'headers':{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}}
   elif path=='/revisions/'+rid+'/found':data={'rows':[],'more':False,'stockDone':False}
   elif path=='/revisions/'+rid+'/native-results':
    data={'rows':[{'number':2,'warehouse':'Общий склад · Резерв','name':'Товар с недостачей','variant':'XL','expected':5000,'first':7000,'second':5000,'checked':None,'arbitration':None,'fact':None,'difference':-2000,'outside':False},{'number':2,'warehouse':'Общий склад · Резерв','name':'Найденный товар','variant':'','expected':0,'first':0,'second':1000,'checked':None,'arbitration':None,'fact':None,'difference':1000,'outside':True}],'next':None,'live':query.get('live')==['1']}
   elif path=='/revisions/'+rid+'/prep':
    data={'name':'Основная ревизия','warehouse':'Склад 1','status':'open','revisionState':'draft','version':state['stockVersion'],'generated':0,'addressEnabled':True,'warehouses':[{'id':'warehouse-a','name':'Основной склад','group_id':'warehouse-a','count':2,'units':5000},{'id':'warehouse-b','name':'Резерв','group_id':'warehouse-a','count':0,'units':0}],'staff':[{'id':'manager','name':'Руководитель склада'},{'id':'a','name':'Анна Иванова'},{'id':'b','name':'Борис Петров'}],'roster':['manager','a','b'],'rosterSaved':True,'load':{}}
   elif path=='/revisions/'+rid+'/prep/rows':
    if query.get('search'):data={'match':2}
    elif opts_body:=body:
     state['stockSaved']=json.loads(opts_body);state['stockVersion']+=1;data={'version':state['stockVersion']}
    else:data={'version':state['stockVersion'],'last':2,'count':2,'units':5000,'incomplete':0,'rows':[{'no':1,'name':'Коробка','variant':'S','expected':'2','address':'А-01'},{'no':2,'name':'Товар','variant':'L','expected':'3','address':'Б-02'}]}
   elif path=='/revisions/'+rid+'/worksheets':data={'name':'Основная ревизия','warehouse':'Склад 1','state':'active','total':50,'clearsDraft':False,'crews':[{'id':'crew1','name':'Анна Иванова','number':1,'first':{'assigned':50,'submitted':10},'second':{'assigned':0,'submitted':0}}],'eligible':[{'id':'crew1','name':'Анна Иванова','number':1},{'id':'crew2','name':'Борис Петров','number':2}],'rows':[{'id':'sheet-'+str(i),'number':i+1,'slot':'first','employee':'crew1' if i%5 else None,'other':'crew2','checker_id':None,'name':'Анна Иванова','group_name':'Группа '+str(i%3+1),'submitted':'2026-11-20T10:00:00Z' if i<10 else None,'waiting':False,'has_draft':i==15,'canAssign':i>=10,'version':1} for i in range(50)]}
   elif path=='/revisions/cabinet':data={'rows':[{'id':'next-sheet','number':12,'slot':'first','title':'Следующая ревизия','warehouse':'Склад 2','done':False,'waiting':False}],'total':1,'ready':1,'active':[]} if state['saved'] else {'rows':[],'total':0,'active':[]}
   elif path=='/revisions/control-cabinet':data={'check':1,'arb':1,'activeCount':1,'waitingArb':0,'rows':[{'id':'control-sheet','number':8,'slot':'check','title':'Контрольная ревизия','warehouse':'Склад 1','stage':'check'}]}
   elif path=='/push/feed':data={'events':[],'cursor':0}
   return {'status':status,'data':data}
  errors=[]
  def open_editor(storage=None):
   page=ctx.new_page();page.set_default_timeout(30000);page.on('pageerror',lambda e:errors.append(str(e)));page.expose_function('fakeAPI',api);page.set_content(html);page.evaluate(mock,{'sid':sid,'storage':storage or {}});page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('[data-count]');return page
  page=open_editor()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,page.evaluate('document.documentElement.scrollWidth'))
  page.locator('[data-count]').nth(0).dblclick();page.locator('[data-count]').nth(0).fill('2+1');page.locator('[data-count]').nth(0).blur();page.wait_for_function("document.querySelector('#status')?.textContent.includes('на сервере')")
  assert state['draft']['counts']['item1']['raw']=='3'
  assert '1 из 2' in page.locator('#rvCountProgress').inner_text()
  state['drop']=True;page.locator('[data-count]').nth(1).dblclick();page.locator('[data-count]').nth(1).fill('4');page.wait_for_function("document.querySelector('#status')?.textContent.includes('на устройстве')")
  assert 'item2' not in state['draft']['counts'];storage=page.evaluate('storageDump()');page.close();state['drop']=False
  page=open_editor(storage)
  assert page.locator('[data-count]').nth(1).input_value()=='4';page.wait_for_function("document.querySelector('#status')?.textContent.includes('на сервере')");assert state['draft']['counts']['item2']['raw']=='4'
  second=open_editor()
  page.locator('[data-count]').nth(0).dblclick();page.locator('[data-count]').nth(0).fill('8');page.wait_for_function("document.querySelector('#status')?.textContent.includes('на сервере')")
  second.locator('[data-count]').nth(0).dblclick();second.locator('[data-count]').nth(0).fill('9');second.wait_for_selector('#rvDraftReview:visible');second.locator('#rvDraftReview').click();second.wait_for_selector('dialog.rv-draft-dialog[open]')
  assert 'сервер «8» / локально «9»' in second.locator('.rv-draft-diff').inner_text()
  assert second.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  second.get_by_role('button',name='Использовать локальную версию').click();second.wait_for_function("document.querySelector('#status')?.textContent.includes('на сервере')")
  assert state['draft']['counts']['item1']['raw']=='9'
  second.get_by_role('button',name='Сдать ведомость').click();second.wait_for_function('location.hash==="#revisionCabinet"');second.locator('.rv-next-step').wait_for();second.screenshot(path=f'/tmp/revision29-cabinet-{width}.png',full_page=True,animations='disabled');assert second.locator('.rv-next-step a').get_attribute('href')=='#s/next-sheet?from=cabinet&round=first'
  assert state['saved']['counts']['item1']['raw']=='9' and state['saved']['counts']['item2']['raw']=='4'
  user['role']='admin';admin=open_editor();assert admin.locator('#desktopNav a[href="#revisionCabinet"]').count()==1 and admin.locator('#desktopNav a[href="#revisions"]').count()==1
  admin.evaluate("location.hash='revisions'");admin.locator('[data-stage="check"]').wait_for();admin.screenshot(path=f'/tmp/revision29-control-{width}.png',full_page=True,animations='disabled');assert admin.locator('.workspace-tabs-inline[aria-label="Управление ревизиями"]').count()==1;assert admin.locator('.workspace-tabs-inline a[href="#revisionCabinet/personal"]').count()==0
  admin.evaluate("location.hash='revisionCabinet/arb'");admin.wait_for_function('location.hash==="#revisions/arb"');admin.locator('[data-stage="arb"]').wait_for()
  admin.evaluate("location.hash='revisions/catalog'");admin.locator('#rvCatalogSearch').wait_for();assert admin.locator('[data-revision-search]').count()==120
  admin.locator('#rvCatalogSearch').fill('Ревизия 119');assert admin.locator('[data-revision-search]:visible').count()==1;assert 'Показано 1 из 120' in admin.locator('#rvCatalogCount').inner_text();admin.locator('#rvCatalogSearch').fill('');admin.locator('#rvCatalogState').select_option('draft');assert admin.locator('[data-revision-search]:visible').count()==40;admin.locator('#rvCatalogState').select_option('');admin.locator('#rvCatalogSearch').fill('нет такой ревизии');assert admin.locator('#rvCatalogEmpty').is_visible();admin.locator('#rvCatalogReset').click();assert admin.locator('[data-revision-search]:visible').count()==120
  admin.evaluate("location.hash='worksheets/'+"+json.dumps(rid));admin.locator('#rvAssignmentPanel>summary').click();admin.locator('#rvWorksheetSearch').wait_for();assert admin.locator('[data-worksheet-search]').count()==50;assert admin.locator('.rv-worksheet-overview>span').count()==4;admin.locator('#rvWorksheetSearch').fill('49');assert admin.locator('[data-worksheet-search]:visible').count()==1;admin.locator('#rvWorksheetSearch').fill('отсутствует');assert admin.locator('#rvWorksheetEmpty').is_visible();admin.locator('#rvWorksheetReset').click();assert admin.locator('[data-worksheet-search]:visible').count()==50;assert admin.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  admin.evaluate("location.hash='progress/'+"+json.dumps(rid));admin.locator('#rvWorksheetMonitor .rv-live-sheet').first.wait_for();assert admin.locator('#rvWorksheetMonitor .rv-live-sheet').count()==2,(admin.locator('#rvWorksheetMonitor .rv-live-sheet').count(),admin.locator('#rvWorksheetMonitor').inner_text());assert 'Старший смены · №4' in admin.locator('#rvWorksheetMonitor').inner_text(),admin.locator('#rvWorksheetMonitor').inner_text();assert 'После двух кругов: 1 расх.' in admin.locator('#rvWorksheetMonitor').inner_text(),admin.locator('#rvWorksheetMonitor').inner_text();admin.locator('#rvFoundRows').get_by_text('Сданных неучтённых позиций нет.',exact=True).wait_for();assert 'Cannot read properties' not in admin.locator('#rvFoundRows').inner_text()
  admin.locator('#rvMonitorStage').select_option('check');admin.wait_for_function("document.querySelectorAll('#rvWorksheetMonitor .rv-live-sheet').length===1");assert 'Старший смены' in admin.locator('#rvWorksheetMonitor').inner_text();assert state['monitorQueries'][-1].get('stage')==['check']
  admin.locator('#rvMonitorRefresh').click();admin.wait_for_function("document.querySelector('#rvMonitorSync').textContent.includes('Обновлено')");assert len(state['monitorQueries'])>=3
  admin.locator('#rvPositionGrid tbody tr').first.wait_for()
  assert admin.locator('#rvPositionGrid tbody tr').count()==2,admin.locator('#rvPositionGrid').inner_text()
  assert '2 − 1' in admin.locator('#rvPositionGrid').inner_text(),admin.locator('#rvPositionGrid').inner_text()
  assert 'Найденный товар' in admin.locator('#rvPositionGrid').inner_text()
  assert '1 / 2 поз.' in admin.locator('#rvWorksheetMonitor').inner_text(),admin.locator('#rvWorksheetMonitor').inner_text()
  admin.locator('#rvMonitorStage').select_option('all');admin.wait_for_function("document.querySelectorAll('#rvPositionGrid tbody tr').length===3")
  assert 'Найденный товар' in admin.locator('#rvPositionGrid').inner_text();assert 'Вне списка' in admin.locator('#rvPositionGrid').inner_text()
  admin.locator('#rvGridDifferences').check();admin.wait_for_function("document.querySelectorAll('#rvPositionGrid tbody tr').length===2")
  assert admin.evaluate("getComputedStyle(document.querySelector('#rvPositionGrid .rv-grid-difference td')).backgroundColor")!='rgba(0, 0, 0, 0)'
  assert admin.locator('#rvPositionGrid .rv-grid-draft').count()==1
  admin.locator('#rvGridDifferences').uncheck();admin.wait_for_function("document.querySelectorAll('#rvPositionGrid tbody tr').length===3")
  admin.screenshot(path=f'/tmp/revision31-monitor-{width}.png',full_page=True,animations='disabled');assert admin.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,admin.evaluate('document.documentElement.scrollWidth'))
  with admin.expect_download() as download:admin.locator('#rvExport').click()
  assert download.value.suggested_filename=='CACTUS-revision-'+rid+'.xlsx'
  exported=load_workbook(io.BytesIO(Path(download.value.path()).read_bytes()),data_only=True)
  assert exported.sheetnames==['Ход ревизии','Исполнители']
  assert exported['Ход ревизии']['C2'].value=='2026-11-24T08:00:00Z' and exported['Ход ревизии']['D2'].value=='2026-11-24T10:00:00Z'
  assert exported['Исполнители'].max_row==66 and exported['Исполнители']['E66'].value=='Исполнитель после 60'
  assert state['integrityChecks']==1 and state['reportRequests']==1
  admin.wait_for_function("document.querySelector('#rvExportStatus').textContent.includes('все исполнители')")
  admin.evaluate("location.hash='prep/'+"+json.dumps(rid));admin.locator('#rvSearch').wait_for();assert admin.locator('#rvSearch').bounding_box()['width']>=200;crew=admin.locator('[data-crew="a"]');assert crew.is_checked();admin.locator('[data-role-person="a"]').select_option('checker');assert crew.is_checked();admin.locator('[data-role-person="a"]').select_option('counter');assert crew.is_checked();admin.locator('[data-no="1"] [data-col="0"]').evaluate("e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})");admin.locator('[data-no="1"] [data-col="0"]').dblclick();admin.locator('[data-no="1"] [data-col="0"]').fill('Коробка изменённая');admin.locator('#rvSave').click();admin.wait_for_function("document.querySelector('#rvSaveStatus').textContent.includes('Изменения сохранены')");assert state['stockSaved']['rows'][0]['name']=='Коробка изменённая';admin.locator('#rvSearch').fill('Товар');admin.locator('#rvSearchGo').click();admin.wait_for_function("document.querySelector('#rvSaveStatus').textContent.includes('Найдена строка 2')");assert admin.locator('[data-no="2"] input').first.evaluate('(e)=>e===document.activeElement');admin.locator('#rvGridSection').scroll_into_view_if_needed();admin.screenshot(path=f'/tmp/revision31-preparation-{width}.png',full_page=True,animations='disabled');assert admin.evaluate('document.documentElement.scrollWidth<=innerWidth+1');admin.close()
  assert not errors,errors
  print('PASS',width,'offline storage, conflict review, submission, revision catalog and worksheet filters',flush=True)
  ctx.close()
 browser.close()
