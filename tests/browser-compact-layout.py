"""Chromium UI via synthetic API and a storage shim (no live credentials or cloud)."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import os,re,base64,posixpath
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
app=code('app.mjs')
mock=r'''()=>{
const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canChat:true,canTasks:true,canDirectory:true,theme:'ocean'},month='2026-11',employees=[{id:'a',name:'Контролёр TEST',department:'Склад',active:true},{id:'b',name:'Старший кладовщик TEST',department:'Склад',active:true}];
window.writes=[];window.rows={};window.versions={};window.confirm=()=>true;
window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'').split('?')[0];let d={};
if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},profile:{},quizzes:{assigned:[]},onboarding:{version:1,status:'completed'}};
else if(path==='/hr')d={month,employees,time:Object.values(rows),timeVersions:Object.entries(versions).map(([k,version])=>({employee_id:k.split('|')[0],day:k.split('|')[1],version})),calendar:{verified:true,plannedDays:20,plannedMinutes:9600,days:Array.from({length:30},(_,i)=>({day:month+'-'+String(i+1).padStart(2,'0'),minutes:i===3||[0,6].includes(new Date(Date.UTC(2026,10,i+1)).getUTCDay())?0:480}))},vacations:[{status:'approved',employee_id:'a',starts:'2026-11-03',ends:'2026-11-03'}],salary:[],paidIds:[],canWriteTime:true,canLockTime:true,locked:false,access:{time:['a','b'],writeTime:['a','b']}};
else if(path==='/plus/time'){const v=JSON.parse(opts.body).rows[0],k=v.id+'|'+v.day;writes.push(v);if(v.remove)delete rows[k];else rows[k]={employee_id:v.id,day:v.day,mark:v.mark,minutes:v.minutes};versions[k]=(versions[k]||0)+1;d={ok:true,version:versions[k]};}
else if(path.endsWith('/native-stats')||path.endsWith('/progress'))d={native:true,name:'Тест',warehouse:'Склад',manages:true,totalDone:0,totalSheets:2,sourcePositions:20,warehouses:1,metrics:{},stages:{},rounds:[],groups:[],staff:employees.map((e,i)=>({name:e.name,slot:i?'second':'first',planned:1,sheets:0,positions:0,units:0,wrong_sheets:0,wrong_positions:0,wrong_units:0,verified_sheets:0,verified_positions:0}))};
else if(path.endsWith('/found'))d={rows:[],more:false,stockDone:false};
else if(path.endsWith('/native-results'))d={rows:[],next:null};
else if(path==='/push/feed')d={events:[],cursor:0};else if(path==='/notifications/badges')d={unread:0,chatUnread:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}});};location.hash='timesheet?month='+month;}
'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [320,375,430,1440]:
  page=browser.new_page(viewport={'width':width,'height':800},has_touch=width<600);page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock);page.add_script_tag(content=app,type='module')
  def cell(id,day):return page.locator(f'input[data-id="{id}"][data-date="2026-11-{day:02d}"]')
  cell('a',1).wait_for();assert cell('a',1).get_attribute('placeholder')=='В';assert cell('a',2).get_attribute('placeholder')=='';assert cell('a',4).get_attribute('placeholder')=='В';assert page.locator('.time-grid th[data-calendar-kind=holiday]').inner_text()=='4\nСР';assert page.locator('.time-grid th[data-calendar-kind=weekend]').count()==9;assert page.locator('#gridPager').is_hidden();assert page.locator('#gridSearch').is_visible();assert page.get_by_text('Календарь сотрудника',exact=True).count()==0
  holiday=page.locator('.time-grid th[data-calendar-kind=holiday]').first.evaluate("e=>getComputedStyle(e).getPropertyValue('--calendar-accent').trim()")
  off=page.locator('.time-grid-tools [data-time-tone=day-off]').first.evaluate("e=>getComputedStyle(e).getPropertyValue('--time-color').trim()")
  weekend=page.locator('.time-grid th[data-calendar-kind=weekend]').first.evaluate("e=>getComputedStyle(e).getPropertyValue('--calendar-accent').trim()")
  assert holiday.lower()=='#49cfe4' and holiday!=off and holiday!=weekend,(holiday,off,weekend)
  def mark(value):
   btn=page.locator(f'[data-time-choice="{value}"]');assert btn.is_enabled();(btn.tap() if width<600 else btn.click());page.wait_for_function("document.querySelector('#gridInfo')?.textContent==='Сохранено'")
  cell('a',1).click();mark('Р');assert cell('a',1).input_value()=='8:00';assert page.locator('[data-time-total=a]').inner_text()=='8:00'
  cell('a',1).press('ArrowRight');assert cell('a',2).evaluate('(x)=>x===document.activeElement');mark('В');assert cell('a',2).input_value()=='В'
  cell('a',2).focus();cell('a',2).press('ArrowRight');assert cell('a',4).evaluate('(x)=>x===document.activeElement');cell('a',4).press('ArrowDown');assert cell('b',4).evaluate('(x)=>x===document.activeElement');cell('b',4).press('ArrowLeft');assert cell('b',3).evaluate('(x)=>x===document.activeElement');cell('b',3).press('ArrowUp');assert cell('b',3).evaluate('(x)=>x===document.activeElement')
  for choice in ['Б','К','О','']:
   mark(choice);assert cell('b',3).input_value()==choice
  cell('a',1).focus();mark('');assert cell('a',1).input_value()=='';assert cell('a',1).get_attribute('placeholder')=='В';assert page.locator('[data-time-total=a]').inner_text()=='0:00'
  cell('a',4).focus();cell('a',4).press('R');page.wait_for_function("rows['a|2026-11-04']?.minutes===480 && !document.querySelector('input[data-id=a][data-date=\"2026-11-04\"]').readOnly");assert cell('a',4).input_value()=='8:00'
  cell('a',4).press('V');page.wait_for_function("rows['a|2026-11-04']?.minutes===0 && !document.querySelector('input[data-id=a][data-date=\"2026-11-04\"]').readOnly");assert cell('a',4).input_value()=='В'
  cell('a',4).press('F2');page.locator('#gridCellMenu:popover-open').wait_for();page.locator('[data-cell-choice="Р"]').click();page.wait_for_function("rows['a|2026-11-04']?.minutes===480 && !document.querySelector('input[data-id=a][data-date=\"2026-11-04\"]').readOnly");assert cell('a',4).input_value()=='8:00'
  if width>=600:
   cell('a',4).dblclick();page.locator('#gridCellMenu:popover-open').wait_for();page.locator('[data-cell-choice=""]').click();page.wait_for_function("!rows['a|2026-11-04'] && !document.querySelector('input[data-id=a][data-date=\"2026-11-04\"]').readOnly");assert cell('a',4).get_attribute('placeholder')=='В'
   cell('a',4).click(button='right');page.locator('#gridCellMenu:popover-open').wait_for();page.keyboard.press('Escape');assert page.locator('#gridCellMenu:popover-open').count()==0
  assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');print('PASS timesheet',width,flush=True)
  page.evaluate("location.hash='progress/22222222-2222-4222-8222-222222222222'");page.locator('.rv-monitor-detail:has(.rv-staff-table)>summary').click();page.locator('.rv-staff-table').wait_for();page.locator('#rvFoundRows').get_by_text('Сданных неучтённых позиций нет.',exact=True).wait_for();assert 'Cannot read properties' not in page.locator('#rvFoundRows').inner_text();first=page.locator('.rv-staff-table tbody td').first;assert first.inner_text()=='Контролёр TEST';assert first.bounding_box()['width']>=140,first.bounding_box();assert page.locator('.rv-staff-table tbody tr').nth(1).bounding_box()['height']<85;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.wait_for_timeout(350);crumb=page.locator('.workspace-crumbs').evaluate("e=>({position:getComputedStyle(e).position,top:getComputedStyle(e).top})");
  if width<600:assert crumb['position']=='relative' and crumb['top'] in ('auto','0px'),crumb
  else:
   bar=page.locator('.workspace-crumbs').bounding_box();head=page.locator('header').bounding_box();assert crumb['position']=='sticky' and bar['y']>=head['height']-2 and bar['y']<head['height']+10,(bar,head,crumb)
  assert not errors,errors
  print('PASS monitor and responsive navigation',width,flush=True);page.close()
 browser.close()
