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
mock=r'''()=>{
const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canChat:true,canTasks:true,canDirectory:true,theme:'glass'};
const employees=[{id:'a',name:'Анна',department:'Склад',active:true},{id:'b',name:'Борис',department:'Склад',active:true}];let config=null,draft=null,final=null,locked=false,templates=[];
const norm=c=>({...c,baseCents:c.base*100,normMinutes:c.normHours*60,metrics:c.metrics.map(m=>({...m,bonusCents:m.bonus*100,tiers:m.tiers?.map(t=>({...t,bonusCents:t.bonus*100}))}))});
const calculate=v=>{const metrics=config.metrics.map((m,i)=>{const actual=v.actual[i],conditionActual=v.conditions[JSON.stringify([m.condition.toLowerCase(),'%',m.period||'month'])]??v.conditions[m.condition],matchedTier=m.tiers.find(t=>(t.minOpen?conditionActual>t.min:conditionActual>=t.min)&&(t.max==null||(t.maxOpen?conditionActual<t.max:conditionActual<=t.max)));return {...m,actual,conditionActual,matchedTier,earned:Math.round(actual*matchedTier.bonusCents)}});const adjustments=v.adjustments.map(a=>({...a,amountCents:a.amount*100})),bonusCents=adjustments.filter(a=>a.kind==='bonus').reduce((n,a)=>n+a.amountCents,0),deductionCents=adjustments.filter(a=>a.kind==='deduction').reduce((n,a)=>n+a.amountCents,0),gross=config.baseCents+metrics.reduce((n,m)=>n+m.earned,0)+bonusCents-deductionCents;return {config,metrics,minutes:9600,base:config.baseCents,gross,computed:gross,advance:0,payout:gross,bonusCents,deductionCents,bonus:bonusCents/100,deduction:deductionCents/100,adjustments,reason:'',override:null}};
window.calls=[];window.confirm=()=>true;window.lockMonth=()=>{locked=true;};window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'');const route=path.split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};calls.push({path,body:v});if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{},onboarding:{version:1,status:'completed'}};else if(route==='/plus/payroll-templates'){d={id:'preset-new',name:v.name,config:norm(v.config)};templates.push(d);}else if(route==='/plus/motivations'){config=norm(v.rows[0].config);d={count:1};}else if(route==='/plus/payroll'){if(v){d=calculate(v);if(v.draft)draft={employee_id:'a',calculation:d,updated_at:5};if(v.save){final={employee_id:'a',calculation:d,updated_at:6};draft=null;}}else d={month:'2026-11',locked,calendar:{verified:true,plannedDays:20,plannedMinutes:9600},employees,motivations:config?[{employee_id:'a',config,updated_at:1}]:[],calculations:final?[final]:[],drafts:draft?[draft]:[],templates,advances:[],salary:[],time:[{employee_id:'a',minutes:9600,mark:''}],paidIds:[]};}else if(route==='/plus/payments')d={rows:[]};else if(route==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}});};location.hash='payroll-staff?month=2026-11&employee=a';
}'''
mock=mock.replace("theme:'glass'","theme:'"+os.environ.get('CACTUS_THEME','glass')+"'")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [375,1440]:
  page=browser.new_page(viewport={'width':width,'height':900});page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html);page.evaluate(mock);page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('#payMotivation')
  page.evaluate('()=>{window.confirm=()=>{throw Error("Unexpected confirmation for untouched form")}}')
  for key,base,count in [('builtin-manager','90000',5),('builtin-senior','70000',5),('builtin-receiver','55000',2),('builtin-picker','55000',2)]:
   page.locator('#payPreset').select_option(key);assert page.locator('[name=base]').input_value()==base;assert page.locator('.metric-row').count()==count;assert page.locator('.metric-row[open]').count()==0;assert 'применён' in page.locator('#payPresetNote').inner_text()
   assert not page.locator('[name=metricName]').first.is_visible()
   if key=='builtin-manager':
    page.locator('#payMotivation').screenshot(path=f'/tmp/pay20-manager-{width}.png',animations='disabled')
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  page.locator('.metric-summary').first.click();assert page.locator('.metric-row[open]').count()==1;assert page.locator('[name=minOpen]').nth(1).input_value()=='1';page.locator('.metric-close').first.click();page.locator('.metric-summary').nth(1).click();page.wait_for_function("document.querySelectorAll('.metric-row[open]').length===1");assert page.locator('.metric-row').nth(1).evaluate('el=>el.open');page.locator('.metric-close').nth(1).click()
  page.locator('[name=base]').fill('56000');page.evaluate('()=>{window.confirm=()=>false}');page.locator('#payPreset').select_option('builtin-manager');assert page.locator('#payPreset').input_value()=='builtin-picker';assert page.locator('[name=base]').input_value()=='56000';page.evaluate('()=>{window.confirm=()=>true}')
  page.locator('[name=base]').fill('60000');page.locator('#payTemplateMore summary').click();page.locator('#payPresetName').fill('Сборщик персональный');page.locator('#paySavePreset').click();page.wait_for_function("document.querySelector('#payPreset').value==='preset-new'")
  old_form=page.locator('#motivationForm').element_handle()
  page.locator('#motivationForm [type=submit]').click()
  page.wait_for_function('el=>!el.isConnected',arg=old_form)
  page.evaluate("location.hash='payroll-summary?month=2026-11&employee=a'");page.wait_for_selector('#salaryCalc');assert page.locator('#salaryCalc [name=conditionFact]').count()==1
  page.locator('[name=conditionFact]').fill('3');page.locator('[name=actual]').nth(0).fill('10000');page.locator('[name=actual]').nth(1).fill('1000');page.locator('.payroll-adjustments summary').click();page.locator('[name=bonus]').fill('5000');page.locator('[name=bonusComment]').fill('Доп. работа');page.locator('[name=deduction]').fill('1000');page.locator('[name=deductionComment]').fill('Основание');page.locator('#addAdjustment').click();page.locator('[name=extraAmount]').fill('200');page.locator('[name=extraComment]').fill('Доплата');page.wait_for_function("document.querySelector('#payDraft')?.disabled===false");assert '68' in page.locator('#payResult').inner_text();page.locator('#payDraft').click();page.wait_for_function("document.querySelector('#salaryCalc')?.innerText.includes('Есть сохранённые показатели')");assert page.locator('[name=extraComment]').input_value()=='Доплата';assert page.locator('[name=conditionFact]').input_value()=='3';assert not page.locator('#payCommit').is_enabled()
  page.evaluate("lockMonth();location.hash='home';");page.wait_for_function("!document.querySelector('#salaryCalc')");page.evaluate("location.hash='payroll?month=2026-11&employee=a'");page.wait_for_function("document.querySelector('#payCommit')?.disabled===false");page.locator('#payCommit').click();page.wait_for_function("document.querySelector('#payResult h3')?.textContent==='Сохранённое начисление'");assert page.evaluate("calls.some(x=>x.body?.save&&x.body.adjustments.length===3&&x.body.conditions[JSON.stringify(['опоздавшие отгрузки, %','%','month'])]===3)");assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors
  print('PASS preset, individual salary, multiple adjustments, draft and final',width,flush=True);page.close()
 browser.close()
