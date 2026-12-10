"""Browser smoke for payroll views using synthetic responses, no real cloud data.
python tests/browser-accounting-layout.py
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
const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canChat:true,canTasks:true,canDirectory:true,theme:'night'};
const employees=[{id:'a',name:'Анна',department:'Склад',active:true},{id:'b',name:'Сотрудник с длинным именем для проверки',department:'Склад',active:true},{id:'c',name:'Другой сотрудник',department:'Отдел',active:true}],config={mode:'fixed',baseCents:4000000,normMinutes:0,metrics:Array.from({length:8},(_,i)=>({name:'Длинное название показателя '+(i+1),unit:'шт.',mode:'unit',target:1,bonusCents:150,cap:100}))};
const calendar={verified:true,plannedDays:20,plannedMinutes:9540};
let paid=false, adjustments=[];
const calculate=(v)=>{let earned=Math.round((v.actual?.[0]||0)*150),bonusCents=Math.round((v.bonus||0)*100),deductionCents=Math.round((v.deduction||0)*100),gross=4000000+earned+bonusCents-deductionCents;return {minutes:480,base:4000000,metrics:[{...config.metrics[0],actual:v.actual?.[0]||0,earned}],adjustment:bonusCents-deductionCents,bonusCents,deductionCents,computed:gross,gross,advance:0,payout:gross,override:null,reason:'',bonus:v.bonus||0,deduction:v.deduction||0}};
let last=calculate({actual:[2]}),version=1,facts=[];
window.calls=[];window.confirm=()=>true;if(!crypto.randomUUID)crypto.randomUUID=()=> 'id-test-'+Math.random().toString(36).slice(2);
window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'');const route=path.split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};calls.push({path,body:v});
if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{}};
else if(route==='/plus/payroll'){if(v){if(facts.length){const f=facts[0].facts[JSON.stringify(['сборка','шт.','month'])];v.actual=[f.value];}d=calculate(v);if(facts.length)d.factVersion=facts[0].updated_at;if(v.save){last=d;version++;}}else d={month:'2026-11',locked:false,calendar,employees,facts,motivations:[{employee_id:'a',config,updated_at:1}],calculations:[],advances:[],salary:[],time:[{employee_id:'a',minutes:480,mark:''}],paidIds:paid?['a']:[]};}
else if(route==='/plus/payroll-facts'){facts=v.rows.map(r=>({employee_id:r.id,updated_at:2,facts:Object.fromEntries(r.changes.map(f=>[f.key,f]))}));d={count:facts.length};}
else if(route==='/plus/payments')d={rows:[{id:'a',name:'Анна',department:'Склад',can_write:true,calculated:true,calculation_current:1,version:1,accrued:last.gross,gross_cents:last.gross,advance_cash:100000,advance_bank:200000,salary_cash:300000,salary_bank:last.gross-600000}],admin:true};
else if(route==='/plus/payroll-statement'){const delta=adjustments.reduce((a,x)=>a+x.cents,0);d={id:'a',month:'2026-11',person:employees[0],earnings:{cents:last.gross},calculation:last,payment:paid?{advance_at:1,salary_at:2,advance_cash:0,advance_bank:0,salary_cash:0,salary_bank:last.gross}:null,adjustments,delta,final:last.gross+delta,transferred:paid?last.gross+delta:0,previous:3900000,canAdjust:paid};}
else if(route==='/plus/payroll-history')d={page:1,more:false,rows:[{id:'x',event_type:'payroll.calculation.create',created_at:1,author:'Владелец',detail:{after:last}}]};
else if(route==='/plus/payroll-adjustment'){adjustments.push({...v,created_at:1});d={id:v.id};}
else if(route==='/hr')d={month:'2026-11',employees,time:[],vacations:[],salary:[],calendar,access:{time:['a','b','c'],vacations:['a','b','c'],salary:['a','b','c'],writeTime:[]}};
else if(route==='/plus/accountable')d={id:'a',page:1,more:false,people:employees.map(e=>({...e,balance:0,can_write:true})),rows:[]};
else if(route==='/push/feed')d={events:[],cursor:0};
return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};
window.markPaid=()=>{paid=true};location.hash='payroll-summary?month=2026-11';
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [375,768,1024,1440]:
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce');page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda err:errors.append(str(err)));page.set_content(html);page.evaluate("Object.defineProperty(window,'localStorage',{value:{data:{},getItem(k){return this.data[k]??null},setItem(k,v){this.data[k]=v},removeItem(k){delete this.data[k]}}})");page.evaluate(mock);page.add_script_tag(content=code('app.mjs'),type='module')
  page.locator('#payPeoplePanel:not([hidden]) .pay-readiness-actions').first.wait_for()
  assert page.locator('[data-ready-fact]').count()==6
  assert not page.locator('.pay-readiness-details').evaluate('e=>e.open')
  page.locator('.pay-readiness-details summary').click()
  assert page.locator('.pay-readiness-details [data-ready-fact]').first.is_visible()
  page.locator('.pay-readiness-details summary').click()
  for row in page.locator('.pay-readiness-item').all():
   assert row.evaluate('e=>e.scrollWidth<=e.clientWidth+1'),row.inner_text()
   assert row.bounding_box()['height']< (270 if width<600 else 180),row.bounding_box()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  page.screenshot(path=f'/tmp/link65-summary-{width}.png',full_page=True,animations='disabled')
  page.locator('[data-ready-fact]').first.click();page.locator('#payMetricsPanel:not([hidden]) [data-ind-value]').first.wait_for()
  assert page.locator('.pay-facts-help').is_visible();assert not page.locator('.pay-facts-help').evaluate('e=>e.open')
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  for route,selector in [('payroll-staff?month=2026-11','#payStaffPanel:not([hidden]) .pay-staff-row'),('payments?month=2026-11','#payRows .payment-row'),('accountable','#accountForm'),('salary','#hrSalary:not([hidden])')]:
   page.evaluate('(route)=>{location.hash=route}',route)
   page.locator(selector).first.wait_for()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),route
  assert not errors,errors
  print('PASS summary, facts, staff, payments, accountable, salary',width,flush=True);page.close()
 browser.close()
