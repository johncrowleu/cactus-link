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
const employees=[{id:'a',name:'Анна',department:'Склад',active:true}],config={mode:'fixed',baseCents:4000000,normMinutes:0,metrics:[{name:'Сборка',unit:'шт.',mode:'unit',target:1,bonusCents:150,cap:100}]};
const calendar={verified:true,plannedDays:20,plannedMinutes:9540};
let paid=false, adjustments=[];
const calculate=(v)=>{let earned=Math.round((v.actual?.[0]||0)*150),bonusCents=Math.round((v.bonus||0)*100),deductionCents=Math.round((v.deduction||0)*100),gross=4000000+earned+bonusCents-deductionCents;return {minutes:480,base:4000000,metrics:[{...config.metrics[0],actual:v.actual?.[0]||0,earned}],adjustment:bonusCents-deductionCents,bonusCents,deductionCents,computed:gross,gross,advance:0,payout:gross,override:null,reason:'',bonus:v.bonus||0,deduction:v.deduction||0}};
let last=calculate({actual:[2]}),version=1;
window.calls=[];window.confirm=()=>true;if(!crypto.randomUUID)crypto.randomUUID=()=> 'id-test-'+Math.random().toString(36).slice(2);
window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'');const route=path.split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};calls.push({path,body:v});
if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{}};
else if(route==='/plus/payroll'){if(v){d=calculate(v);if(v.save){last=d;version++;}}else d={month:'2026-11',locked:true,calendar,employees,motivations:[{employee_id:'a',config,updated_at:1}],calculations:[{employee_id:'a',calculation:last,updated_at:version}],advances:[],salary:[{employee_id:'a',cents:last.gross,advance_cents:0,payout_cents:last.gross}],time:[{employee_id:'a',minutes:480,mark:''}],paidIds:paid?['a']:[]};}
else if(route==='/plus/payments')d={rows:[{id:'a',name:'Анна',department:'Склад',can_write:true,calculated:true,calculation_current:1,version:1,accrued:last.gross,gross_cents:last.gross,advance_cash:100000,advance_bank:200000,salary_cash:300000,salary_bank:last.gross-600000}],admin:true};
else if(route==='/plus/payroll-statement'){const delta=adjustments.reduce((a,x)=>a+x.cents,0);d={id:'a',month:'2026-11',person:employees[0],earnings:{cents:last.gross},calculation:last,payment:paid?{advance_at:1,salary_at:2,advance_cash:0,advance_bank:0,salary_cash:0,salary_bank:last.gross}:null,adjustments,delta,final:last.gross+delta,transferred:paid?last.gross+delta:0,previous:3900000,canAdjust:paid};}
else if(route==='/plus/payroll-history')d={page:1,more:false,rows:[{id:'x',event_type:'payroll.calculation.create',created_at:1,author:'Владелец',detail:{after:last}}]};
else if(route==='/plus/payroll-adjustment'){adjustments.push({...v,created_at:1});d={id:v.id};}
else if(route==='/push/feed')d={events:[],cursor:0};
return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};
window.markPaid=()=>{paid=true};location.hash='payroll-summary?month=2026-11';
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [375,1440]:
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce');errors=[];page.on('pageerror',lambda err:errors.append(str(err)));page.set_content(html);page.evaluate("Object.defineProperty(window,'localStorage',{value:{data:{},getItem(k){return this.data[k]??null},setItem(k,v){this.data[k]=v},removeItem(k){delete this.data[k]}}})");page.evaluate(mock);page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('[data-summary-toggle=a]')
  assert page.locator('[data-person=a]').count()==1
  page.locator('[data-summary-toggle=a]').click();page.locator('[data-person=a]').click();page.wait_for_selector('#salaryCalc')
  assert page.locator('[data-pay-id=a] [name=advanceCash]').is_visible()
  assert page.locator('[data-pay-id=a] [data-pay-diff]').inner_text()=='Распределено полностью'
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  assert page.evaluate("document.querySelector('#payCalculation').compareDocumentPosition(document.querySelector('#payMotivation')) & Node.DOCUMENT_POSITION_FOLLOWING")
  if width==1440:
   toggle=page.locator('#desktopNavToggle');assert toggle.is_visible();toggle.click();assert page.locator('html').get_attribute('data-desktop-nav-mode')=='compact';toggle.click();assert not page.locator('#desktopNav').is_visible();toggle.click();assert page.locator('#desktopNav').is_visible()
   assert page.evaluate("JSON.parse(localStorage.getItem('cactus.desktopNav')).mode==='full'")
  assert not errors,errors; print('PASS monthly worksheet, payment splits, navigation',width,flush=True);page.close()
 browser.close()
