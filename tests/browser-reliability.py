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
mock=r'''({state,stored})=>{
window.server=state;window.stored=stored;const fake={get length(){return Object.keys(stored).length},key:i=>Object.keys(stored)[i],getItem:k=>stored[k]??null,setItem:(k,v)=>{stored[k]=String(v)},removeItem:k=>{delete stored[k]}};Object.defineProperty(window,'sessionStorage',{value:fake,configurable:true});
const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canChat:true,canTasks:true,canDirectory:true,theme:'mint'},month='2026-11',day=month+'-01';
window.confirm=()=>true;
window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'').split('?')[0];let d={},status=200;
if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},profile:{},quizzes:{assigned:[]},onboarding:{version:1,status:'completed'}};
else if(path==='/hr')d={month,employees:[{id:'a',name:'Анна',department:'Склад',active:true}],time:[{employee_id:'a',day,minutes:state.minutes,mark:''}],timeVersions:[{employee_id:'a',day,version:state.version}],vacations:[],salary:[],paidIds:[],canWriteTime:true,canLockTime:true,locked:false,access:{time:['a'],writeTime:['a']}};
else if(path==='/plus/time'){const v=JSON.parse(opts.body).rows[0];state.calls.push(v);if(v.version===state.version){if(v.minutes!==state.minutes){state.minutes=v.minutes;state.version++;state.commits++;}}else if(!(v.version+1===state.version&&v.minutes===state.minutes)){status=409;d={error:'Ячейка изменилась.'};}if(status===200)d={ok:true,count:1,version:state.version};if(state.mode==='lost'){state.mode='ok';throw new TypeError('network');}}
else if(path==='/push/feed')d={events:[],cursor:0};else if(path==='/notifications/badges')d={unread:0,chatUnread:0};return new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});};location.hash='timesheet?month='+month;}
'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [375,1440]:
  def setup(state,stored):
   page=browser.new_page(viewport={'width':width,'height':850});page.set_default_timeout(8000)
   errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock,dict(state=state,stored=stored));page.add_script_tag(content=app,type='module')
   cell=page.locator('#gridRows input[data-date="2026-11-01"]');cell.wait_for();return page,cell,errors
  page,cell,errors=setup(dict(minutes=480,version=1,mode='lost',calls=[],commits=0),{})
  assert cell.input_value()=='8:00';cell.fill('9');cell.press('Enter');page.wait_for_function("document.querySelector('#gridInfo')?.textContent.includes('Не подтверждено: 1')")
  assert cell.input_value()=='9:00' and cell.get_attribute('readonly') is not None
  assert page.locator('[data-time-total=a]').inner_text()=='8:00';assert page.evaluate('server.commits')==1
  state=page.evaluate('server');stored=page.evaluate('stored');assert stored and not errors;page.close()
  # Recreate app with the same tab storage snapshot, mimicking reload under a storage shim.
  page,cell,errors=setup(state,stored);page.wait_for_function("document.querySelector('#gridInfo')?.textContent.includes('Не подтверждено: 1')")
  assert page.evaluate('server.calls.length')==1;page.locator('#gridRetry').click();page.wait_for_function("document.querySelector('#gridInfo')?.textContent==='Сохранено'")
  assert page.evaluate('server.commits===1 && server.calls.length===2 && JSON.stringify(server.calls[0])===JSON.stringify(server.calls[1])')
  assert page.locator('[data-time-total=a]').inner_text()=='9:00';assert not page.evaluate('Object.keys(stored).length')
  page.evaluate('server.minutes=600;server.version++');cell.fill('11');cell.press('Enter');page.wait_for_function("document.querySelector('#gridInfo')?.textContent.includes('Не подтверждено: 1')")
  assert page.evaluate('server.minutes')==600 and cell.input_value()=='11:00'
  page.locator('#gridCheck').click();page.wait_for_function("document.querySelector('#gridRecoveryList')?.textContent.includes('10:00')")
  page.locator('#gridDiscard').click();page.wait_for_function("document.querySelector('#gridRows input[data-date=\"2026-11-01\"]')?.value==='10:00'")
  assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  print('PASS',width,'lost response, simulated reload, explicit retry, no duplicate, conflict, reconcile, discard',flush=True);page.close()
 browser.close()
