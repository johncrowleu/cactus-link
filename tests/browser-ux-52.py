"""Offline Chromium: actual report view and nav functions; synthetic API/session.
Run with Python Playwright and installed Chromium; no credentials or deployment."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,re,base64
root=Path(__file__).resolve().parents[1]
css=(root/'public/cactus-bundle.css').read_text()
legacy_css=css.split('/* source: cactus-ux-52.css */')[0]
grid=(root/'public/revision-grid.mjs').read_text().replace('export function bindRevisionGrid','function bindRevisionGrid')
js=grid+'\n'+(root/'public/views/revision-analytics.mjs').read_text().replace("import {bindRevisionGrid} from '../revision-grid.mjs?v=26.12.20';",'').replace("import {watchRevisionLive} from '../revision-live.mjs?v=26.12.20';","const watchRevisionLive=()=>({dispose(){}});")+'\nwindow.ra={revisionAnalyticsView,revisionPricesView,revisionStockView};'
app=(root/'public/app.mjs').read_text()
nav_code=app[app.index('function configureDesktopNav('):app.index('function setChatUnread(')]
icons=app[app.index('const navIcons='):app.index('const canScope=')]
compact=(root/'public/compact-navigation.mjs').read_text().replace('export function bindCompactNavigation','function bindCompactNavigation')
# Stub only surrounding authenticated app context; use production nav rendering and event handlers.
nav_prefix="""const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('\"','&quot;');let user={id:'admin',role:'admin',canTasks:true,canChat:true},navSignature='',chatUnread=0;const integrationLinks=[];const choices=()=>[['home','Главная'],['notifications','Уведомления'],['announcements','Оповещения'],['revisionCabinet','Кабинет'],...(user.role==='employee'?[]:[['revisions','Ревизии'],['revision-reports','Отчёты по ревизиям']]),['accounting','Бухгалтерия'],['tasks','Задачи'],['messages','Мессенджер'],['directory','Сотрудники'],['departments','Отделы'],['settings','Настройки']];"""
nav_script=nav_prefix+icons+compact+nav_code+"\nwindow.testNav={draw:(hash,role='admin')=>{user.role=role;location.hash=hash;navSignature='';nav()}};"
html=(root/'public/index.html').read_text();symbols=''.join(re.findall(r'<symbol\b.*?</symbol>',html,re.S))
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(viewport={'width':1366,'height':900});page.set_default_timeout(8000);errs=[];page.on('pageerror',lambda e:errs.append(str(e)))
 page.set_content('<html data-theme="night"><head><style id="bundle">'+css+'</style></head><body class="signed-in"><svg style="position:absolute;width:0;height:0" aria-hidden="true">'+symbols+'</svg><aside id="desktopNav"></aside><button id="desktopNavToggle" style="position:fixed;top:4px;right:4px;z-index:50">Меню</button><main class="container"><div class="page" id="demo"></div></main><nav id="mobileNav"></nav><dialog id="sectionMenu"></dialog></body></html>')
 page.add_script_tag(content=nav_script,type='module');page.wait_for_function('window.testNav');page.evaluate('testNav.draw("#revision-reports")')
 page.add_script_tag(content=js,type='module');page.wait_for_function('window.ra')
 page.add_script_tag(content=(root/'public/ui-controls.mjs').read_text()+'\ninstallControls();',type='module')
 dates=(root/'public/date-controls.mjs').read_text();cal=(root/'public/production-calendar.mjs').read_bytes();dates=re.sub(r"'./production-calendar.mjs[^']*'", "'data:text/javascript;base64,"+base64.b64encode(cal).decode()+"'",dates,count=1)
 page.add_script_tag(content=dates+'\ninstallDateControls();',type='module')
 page.evaluate('''() => {const types=[{key:'закупочная',name:'Закупочная'},{key:'оптовая',name:'Оптовая'}];const fin=types.map((t,i)=>({...t,plus:String(9640000*(i+1)),minus:String(12860000*(i+1)),net:String(-3220000*(i+1)),missing:2}));const totals={positions:24860,plus:96000,minus:128000,matched:23800,check:180,arb:42,sheets:120};const data={warehouses:['Склад Владивосток'],available:[{id:'r1',name:'Ноябрь',warehouse:'Склад Владивосток'}],revisions:[{id:'r1',name:'Ноябрь',warehouse:'Склад Владивосток',ruleset:3,positions:24860,plus:96000,minus:128000,matched:23800,check:180,arb:42,sheets:120,participants:14,finished:'2026-11-25T10:00:00Z',started:'2026-11-24T10:00:00Z'}],types,financial:fin,staff:[{id:'u1',name:'Сергей',slot:'first',positions:960,wrong:8,units:12000,sheets:24,money:{'закупочная':'120000'}}],chart:[18,29,17,35,26,42].map((v,i)=>({month:'2026-'+String(i+6).padStart(2,'0'),plus:v*1000,minus:[35,22,30,16,24,10][i]*1000,finance:Object.fromEntries(types.map(t=>[t.key,{plus:String(v*100000),minus:String([35,22,30,16,24,10][i]*100000)}]))})),totals,legacy:0,details:[],detailTotal:0,page:0};window.mockReport=data;window.pd={revision:'Демо',state:'active',editable:true,version:1,types:Array.from({length:15},(_,i)=>({id:'t'+i,name:'Цена '+(i+1)})),rows:[{name:'Товар А',variant:'Classic',key:'a',values:{t0:8500}},{name:'Товар Б',variant:'Mint',key:'b',values:{t0:10000}}],total:2,page:0};window.ctx={id:'r1',esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll('>','&gt;'),layout:s=>document.getElementById('demo').innerHTML=s,alive:()=>true,error:e=>{throw e},run:(b,f)=>async e=>{e?.preventDefault();await f()},api:async (url,body)=>{if(url.includes('/analytics'))return structuredClone(window.mockReport);if(body){if(body.action==='type')pd.types.push({id:'new',name:body.name});if(body.action==='rows')for(const r of body.rows){const dest=pd.rows.find(x=>x.name===r.name);if(dest)for(const [k,v]of Object.entries(r.values))dest.values[k]=v===''?null:Number(v.replace(',','.'))*100;}pd.version++;return {version:pd.version};}return structuredClone(pd)}};}''')
 page.evaluate('ra.revisionAnalyticsView(ctx)');page.locator('.ra-chart svg').wait_for();page.locator('#raFrom').locator('..').locator('.cl-date-toggle').wait_for();page.wait_for_timeout(1400)
 group=page.locator('#desktopNav details').filter(has=page.locator('summary',has_text=re.compile('^Склад$')));assert group.count()==1 and group.get_attribute('open') is not None
 assert group.locator('a').count()==3;assert group.locator('a[href="#revisions"]').count()==1;assert page.locator('#desktopNav > nav > a[href="#revisions"]').count()==0
 assert group.locator('a[aria-current=page]').get_attribute('href')=='#revision-reports';assert page.locator('#desktopNav a[href="#revisionCabinet"]').count()==1
 for r in ['#r/r1','#prices/r1','#stock-edit/r1','#worksheets/r1']:
  page.evaluate('(r)=>testNav.draw(r)',r);assert group.locator('a[aria-current=page]').get_attribute('href')=='#revisions'
 page.evaluate('testNav.draw("#revision-reports")')
 before=page.locator('#demo').bounding_box()['height'];page.evaluate('(c)=>document.querySelector("#bundle").textContent=c',legacy_css);old_height=page.locator('#demo').bounding_box()['height'];page.evaluate('(c)=>document.querySelector("#bundle").textContent=c',css);assert before<old_height,(before,old_height)
 print('Populated report height old/new:',round(old_height),round(before),flush=True)
 for theme in ['night','mint','ocean','dusk','glass']:
  page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
  assert page.locator('.ra-line').count()==2
  assert page.locator('#raExport').evaluate('(e)=>getComputedStyle(e).boxShadow')!='none'
  assert page.locator('#demo').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
 page.evaluate('document.documentElement.dataset.theme="night"');page.screenshot(path=os.environ.get('CACTUS_PREVIEW52','/tmp/link52-filled.png'),full_page=True)
 page.locator('[data-ratab=staff]').click();page.locator('.ra-bar-row').wait_for();page.locator('[data-ratab=general]').click();page.get_by_role('heading',name='Ревизии за период').wait_for();page.locator('[data-ratab=finance]').click();page.locator('.ra-chart').wait_for()
 page.evaluate('window.savedReport=structuredClone(mockReport);mockReport={...mockReport,types:[],financial:[],revisions:[],available:[],staff:[],chart:[],totals:Object.fromEntries(Object.keys(mockReport.totals).map(k=>[k,0]))}');page.locator('#raLoad').click();page.get_by_text('Нет данных для графика.').wait_for();page.wait_for_timeout(500)
 empty_height=page.locator('#demo').bounding_box()['height'];page.evaluate('(c)=>document.querySelector("#bundle").textContent=c',legacy_css);old_empty=page.locator('#demo').bounding_box()['height'];page.evaluate('(c)=>document.querySelector("#bundle").textContent=c',css);assert empty_height<old_empty,(empty_height,old_empty)
 print('Empty report height old/new:',round(old_empty),round(empty_height),flush=True);page.screenshot(path='/tmp/link52-empty.png',full_page=True)
 for width in [320,375,768,1024,1366]:
  page.set_viewport_size({'width':width,'height':812});page.wait_for_timeout(250)
  assert page.locator('#demo').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1'),width
  assert page.locator('#raFrom').bounding_box()['width']>60,width
  if width<=700:assert page.locator('#raLoad').bounding_box()['height']>=44
 page.set_viewport_size({'width':375,'height':812});page.locator('#openSections').click();warehouse=page.locator('#sectionMenu .menu-group').filter(has=page.get_by_role('heading',name='Склад',exact=True));assert warehouse.locator('a[href="#revisions"]').is_visible();assert warehouse.locator('a[href="#revision-reports"]').is_visible();page.locator('#sectionMenu').evaluate('(e)=>e.close()');page.screenshot(path='/tmp/link52-mobile-empty.png',full_page=True)
 page.evaluate('testNav.draw("#revisionCabinet","employee")');assert page.locator('#sectionMenu a[href="#revision-reports"]').count()==0;assert page.locator('#desktopNav a[href="#revisions"]').count()==0
 page.evaluate('testNav.draw("#revision-reports");mockReport=savedReport');page.locator('#raLoad').click();page.locator('.ra-chart').wait_for();page.screenshot(path='/tmp/link52-mobile-filled.png',full_page=True)
 page.emulate_media(reduced_motion='reduce');assert page.locator('.ra-reveal').evaluate('(e)=>getComputedStyle(e).animationName')=='none'
 assert not errs,errs
 print('PASS: grouped nav, nested routes, employee menu, actual filter controls, all five themes, three tabs, empty/filled reports, five widths, mobile menu, reduced motion',flush=True)
 b.close()
