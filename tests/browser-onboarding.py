"""Tour and help screens through Chromium with synthetic authenticated API responses.
Run CACTUS_CHROMIUM=/usr/bin/chromium python tests/browser-onboarding.py.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import re,base64,posixpath,os
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
# Test harness embeds CSS directly; the real load event does not fire here.
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
app=code('app.mjs')
mock=r'''({role,theme,status,route,urgent,fail})=>{const owner=role==='admin'; const user={id:role,name:owner?'Владелец':'Сотрудник',role,owner,rootOwner:owner,theme,canChat:owner,canTasks:owner,canDirectory:owner,canDocs:owner,canQuiz:owner,canEvents:owner,policy:{scopes:{'time.read':'self','salary.read':'self','vacation.read':'self'},switches:{}}};window.guideState={version:1,status};window.decisions=[];window.failGuide=fail;const notifications={items:urgent?[{label:'Ревизия',title:'Новая ревизия',key:'rev1'}]:[],unread:urgent?1:0};window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'').split('?')[0];let d={};if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications,profile:{name:user.name},onboarding:window.guideState,quizzes:{assigned:[]}};else if(path==='/profile/onboarding'){const decision=JSON.parse(opts.body);window.decisions.push(decision);if(window.failGuide)return new Response('{"error":"Offline"}',{status:503,headers:{'Content-Type':'application/json'}});if(window.guideState.status!=='completed')window.guideState=decision;d=window.guideState;}else if(path==='/home')d={today:'2026-11-22',generatedAt:Date.now(),leave:{items:[],approval:null},...(owner?{tasks:{counts:{active:0,overdue:0,today:0,review:0},items:[],reviews:[],canCreate:true},events:{items:[]},quizzes:{pending:0}}:{})};else if(path==='/notifications')d=notifications;else if(path==='/revisions/cabinet')d={rows:[],total:0,ready:0,pending:0,active:[]};else if(path==='/revisions/control-cabinet')d={rows:[],check:0,arb:0,activeCount:0};else if(path==='/directory')d={departments:[],employees:[]};else if(path==='/tasks')d={tasks:[]};else if(path==='/push/feed')d={events:[],cursor:0};else if(path==='/profile')d={name:user.name};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};location.hash=route;}'''
def boot(browser,width,role='employee',theme='glass',status='new',route='home',urgent=False,fail=False,height=780):
 page=browser.new_page(viewport={'width':width,'height':height},device_scale_factor=1);page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock,dict(role=role,theme=theme,status=status,route=route,urgent=urgent,fail=fail));page.add_script_tag(content=app,type='module');return page,errors
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM'),args=['--no-sandbox'])
 for width in [360,375,430,1440]:
  for role,theme in [('employee','glass'),('admin','mint')]:
   page,errors=boot(browser,width,role,theme,height=660 if width==360 else 850)
   modal=page.locator('#linkGuide');modal.wait_for();assert modal.is_visible();assert modal.get_by_text('Шаг 1 из',exact=False).is_visible();assert modal.locator('[data-guide-back]').is_disabled();steps=[]
   while True:
    steps.append(modal.locator('#guide-title').inner_text());assert page.evaluate('''()=>{const d=document.querySelector('#linkGuide');const r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1}'''),(role,width,steps[-1])
    next_=modal.locator('[data-guide-next]');label=next_.inner_text();next_.click();
    if label=='Готово':break
   assert ('Подготовь рабочее пространство' in steps)==(role=='admin');assert len(steps)==(7 if role=='admin' else 4),steps
   page.wait_for_function("window.guideState.status==='completed'");assert page.evaluate('window.decisions')==[{'version':1,'status':'completed'}];assert page.locator('[data-guide-welcome]').count()==0
   page.locator('#accountToggle').click();page.locator('#topPopover a[href="#help"]').click();page.wait_for_selector('.guide-help-grid');assert page.locator('.guide-help-grid a[href="#management"]').count()==(1 if role=='admin' else 0)
   if role=='employee':assert page.locator('.guide-help-grid a[href="#tasks"]').count()==0
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors;print('PASS completion and help',width,role,flush=True);page.close()
 # saved state, priority of real work, deep link, failure/retry and Escape.
 page,errors=boot(browser,375,status='completed');page.wait_for_selector('#smartHome');assert page.locator('#linkGuide').count()==0;page.close()
 page,errors=boot(browser,375,route='settings');page.wait_for_selector('#theme');assert page.locator('#linkGuide').count()==0;page.close()
 page,errors=boot(browser,375,urgent=True);page.wait_for_selector('.revision-prompt[open]');assert page.locator('#linkGuide').count()==0;page.locator('.revision-prompt button[value=later]').click();page.locator('[data-guide-welcome] button').click();page.wait_for_selector('#linkGuide');page.keyboard.press('Escape');page.wait_for_function("window.guideState.status==='skipped'");assert not errors,errors;page.close()
 page,errors=boot(browser,375,fail=True);page.wait_for_selector('#linkGuide');page.locator('[data-guide-next]').click();page.locator('[data-guide-back]').click();assert page.locator('#guide-title').inner_text()=='Всё рабочее — в Линке';page.locator('[data-guide-skip]').click();page.get_by_text('Не удалось сохранить результат знакомства.').wait_for();page.evaluate('window.failGuide=false');page.locator('[data-guide-retry]').click();page.wait_for_function("window.guideState.status==='skipped'");page.wait_for_selector('[data-guide-save-status]',state='detached');assert not errors,errors;page.close()
 print('PASS restored status, deep link, revision priority, Escape, retry',flush=True);browser.close()
