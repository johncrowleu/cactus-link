"""Browser smoke for payroll views using synthetic responses, no real cloud data.
CACTUS_CHROMIUM=/usr/bin/chromium python tests/browser-payroll.py
"""
from pathlib import Path
import re, base64, posixpath, os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
    s=(root/name).read_text()
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>')
html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html)
html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
mock=r'''(legacy)=>{
 const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canChat:true,canTasks:true,canDirectory:true,theme:'glass'};
 const employees=[{id:'a',name:'Анна',department_id:'d1',department:'Склад',active:true}];let config=legacy?{mode:'prorated',baseCents:5000000,normMinutes:9000,metrics:[]}:null;
 window.calls=[];window.confirm=()=>true;window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'');const route=path.split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};calls.push({path,body:v});
 if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{},onboarding:{version:1,status:'completed'}};
 else if(route==='/plus/payroll'&&!v)d={month:'2026-11',locked:false,calendar:{verified:true,plannedDays:20,plannedMinutes:9600},calendars:{d1:{verified:true,plannedDays:20,plannedMinutes:9600}},employees,motivations:config?[{employee_id:'a',config,updated_at:1}]:[],calculations:[],advances:[],salary:[],time:[],paidIds:[]};
 else if(route==='/plus/motivations'){const c=v.rows[0].config;config={mode:c.mode,baseCents:c.base*100,normMinutes:c.normHours*60,metrics:c.metrics.map(m=>({...m,bonusCents:m.bonus*100}))};d={count:1};}
 else if(route==='/plus/payroll'&&v)d={minutes:0,base:0,gross:0,payout:0,advance:0,metrics:[],bonus:0,deduction:0};else if(route==='/plus/payments')d={rows:[]};else if(route==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}});};location.hash='payroll-staff?month=2026-11';}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 app=code('app.mjs')
 for width in [320,375,430,1440]:
  for legacy in [False,True]:
   page=browser.new_page(viewport={'width':width,'height':880},reduced_motion='reduce');page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
   page.set_content(html);page.evaluate(mock,legacy);page.add_script_tag(content=app,type='module');page.locator('[data-staff-person=a]').click();page.wait_for_selector('#payMotivation')
   if not page.locator('#payMotivation').evaluate('el=>el.open'):page.locator('#payMotivation summary').first.click()
   f=page.locator('#motivationForm');assert f.locator('[name=norm]').count()==0
   assert f.locator('[name=mode]').input_value()==('prorated' if legacy else 'workdays')
   assert page.locator('.payroll-status').inner_text().endswith('20 дн. / 160 ч')
   assert page.locator('#accountOther option').count()>=3
   assert not page.locator('#workspaceBack').is_visible() and page.locator('#pageBack').is_visible()
   assert not f.locator('#addMetric').is_visible()
   if legacy:
    assert f.locator('#payNormNote').is_visible();assert '150' in f.locator('#payNormNote').inner_text()
    old_form=f.element_handle();f.locator('[type=submit]').click();page.wait_for_function("calls.some(x=>x.body?.rows?.[0]?.config?.normHours===150)")
    page.wait_for_function('el=>!el.isConnected',arg=old_form)
    if not page.locator('#payMotivation').evaluate('el=>el.open'):page.locator('#payMotivation summary').first.click()
    page.locator('[name=mode]').evaluate("el=>{el.value='workdays';el.dispatchEvent(new Event('change',{bubbles:true}));}")
   else:
    f.locator('[name=base]').fill('50000');f.locator('#payRuleOpen').click();f.locator('#addMetric').click();f.locator('#payRuleMenu [name=name]').fill('Сборка');f.locator('#payRuleMenu [name=unit]').fill('шт.');f.locator('#payWizardNext').click();f.locator('#payRuleMenu [name=bonus]').fill('2.5');f.locator('#payWizardNext').click();f.locator('#payWizardNext').click();assert not f.locator('#payRuleMenu').is_visible()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   f.locator('[type=submit]').click();page.wait_for_function("calls.some(x=>x.body?.rows?.[0]?.config?.mode==='workdays'&&x.body.rows[0].config.normHours===0)")
   if not legacy:
    page.locator('.payroll-context-links a[href^="#payroll?"]').click();page.wait_for_selector('#payMetricsPanel:not([hidden]) [data-ind-value]');assert 'Сборка' in page.locator('#payMetricsPanel').inner_text()
   assert not errors,errors;print('PASS simplified payroll',width,'legacy migration' if legacy else 'new calendar and rule menu',flush=True);page.close()
 browser.close()
