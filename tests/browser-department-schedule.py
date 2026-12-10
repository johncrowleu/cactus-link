"""Real browser modules with a synthetic API: configure the department and use its schedule."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import mimetypes,os,re,base64,posixpath
root=Path(__file__).resolve().parents[1]/'public'
mock=r'''(()=>{
const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canDirectory:true,theme:'glass'};
const month='2026-12',employees=[{id:'a',name:'Анна',department:'Склад',department_id:'d',active:true},{id:'b',name:'Борис',department:'Офис',department_id:'bdep',active:true}];
const depts=[{id:'d',name:'Склад',active:1,schedules:[]},{id:'bdep',name:'Офис',active:1,schedules:[]}];
let history=null;const rows={},versions={};window.writes=[];window.confirm=()=>true;
const days=fn=>Array.from({length:31},(_,i)=>({day:month+'-'+String(i+1).padStart(2,'0'),...fn(i)}));
const base=days(i=>({minutes:[0,6].includes(new Date(Date.UTC(2026,11,i+1)).getUTCDay())||i===30?0:480}));
const cal=ds=>({month,days:ds,verified:true,plannedDays:ds.filter(d=>d.minutes>0).length,plannedMinutes:ds.reduce((n,d)=>n+d.minutes,0)});
window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'').split('?')[0];const v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};
if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},profile:{},quizzes:{assigned:[]},onboarding:{version:1,status:'completed'}};
else if(path==='/directory')d={employees,departments:depts,canManage:true};else if(path==='/admin/roles')d={roles:[],positions:[]};
else if(path==='/directory/departments'){window.saved=v;const s=v.schedule;history={effective_day:s.effectiveDay,work_days:+s.workDays,rest_days:+s.restDays,shift_minutes:+s.shiftHours*60};depts[0].schedules=[history];d={id:'d'};}
else if(path==='/hr'){const custom=history?days(i=>({minutes:i%4<2?720:0,shiftMinutes:720,cyclic:true})):base;d={month,employees,calendar:cal(base),calendars:{d:cal(custom),bdep:cal(base)},time:Object.values(rows),timeVersions:Object.entries(versions).map(([k,version])=>({employee_id:k.split('|')[0],day:k.split('|')[1],version})),vacations:[],salary:[],paidIds:[],canWriteTime:true,canLockTime:true,locked:false,access:{time:['a','b'],writeTime:['a','b']}};}
else if(path==='/plus/time'){for(const r of v.rows){const k=r.id+'|'+r.day;writes.push(r);rows[k]={employee_id:r.id,day:r.day,minutes:r.minutes,mark:r.mark};versions[k]=(versions[k]||0)+1;}d={ok:true,count:v.rows.length,version:1};}
else if(path==='/push/feed')d={events:[],cursor:0};else if(path==='/notifications/badges')d={unread:0,chatUnread:0};
return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}});};
})();'''
def code(name):
    s=(root/name).read_text()
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>')
html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^"]+)"',m[0]) else '',html)
html=re.sub(r'<script type="module"[^>]*></script>','',html)
app=code('app.mjs')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    for width in [375,1440]:
        page=browser.new_page(viewport={'width':width,'height':900},service_workers='block');page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock);page.evaluate("location.hash='departments'");page.add_script_tag(content=app,type='module');
        page.locator('[data-department="d"]').click();form=page.locator('#departmentCard');form.locator('[name=workDays]').fill('2');form.locator('[name=restDays]').fill('2');form.locator('[name=shiftHours]').fill('12');form.locator('[name=effectiveDay]').fill('2026-12-01');assert '2/2' in page.locator('#departmentScheduleSummary').inner_text();form.locator('button[type=submit]').click();page.wait_for_function('window.saved?.schedule?.shiftHours==="12"');page.wait_for_function('document.querySelector("#departmentCard [name=shiftHours]")?.value==="12"');
        page.evaluate("location.hash='timesheet?month=2026-12'");cell=lambda id,day:page.locator(f'input[data-id="{id}"][data-date="2026-12-{day:02d}"]');cell('a',1).wait_for();assert cell('a',3).get_attribute('placeholder')=='В';assert cell('b',3).get_attribute('placeholder')=='';assert '192 ч' in page.locator('#gridRows').inner_text();page.locator('#gridDepartment').select_option('id:d',force=True);assert '192 ч' in page.locator('#gridNorm').inner_text();cell('a',1).click();cell('a',1).press('R');page.wait_for_function('writes.some(x=>x.id==="a"&&x.minutes===720)');page.wait_for_function("document.querySelector('input[data-id=a][data-date=\"2026-12-01\"]').value==='12:00'");page.locator('#gridBatch summary').click();page.locator('#gridBatchPerson').select_option('a',force=True);page.locator('#gridTo').fill('5');page.locator('#gridPreview').click();assert '24:00' in page.locator('#gridBatchReview').inner_text();page.locator('#gridBatchReview button').click();page.wait_for_function('writes.some(x=>x.day==="2026-12-05"&&x.minutes===720)');assert not errors,errors;print('PASS department → schedule → grid → 12h shortcut and bulk filling',width,flush=True);page.close()
    browser.close()
