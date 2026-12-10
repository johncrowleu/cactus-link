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
else if(route==='/plus/payments')d={rows:[],admin:true};
else if(route==='/plus/payroll-statement'){const delta=adjustments.reduce((a,x)=>a+x.cents,0);d={id:'a',month:'2026-11',person:employees[0],earnings:{cents:last.gross},calculation:last,payment:paid?{advance_at:1,salary_at:2,advance_cash:0,advance_bank:0,salary_cash:0,salary_bank:last.gross}:null,adjustments,delta,final:last.gross+delta,transferred:paid?last.gross+delta:0,previous:3900000,canAdjust:paid};}
else if(route==='/plus/payroll-history')d={page:1,more:false,rows:[{id:'x',event_type:'payroll.calculation.create',created_at:1,author:'Владелец',detail:{after:last}}]};
else if(route==='/plus/payroll-adjustment'){adjustments.push({...v,created_at:1});d={id:v.id};}
else if(route==='/push/feed')d={events:[],cursor:0};
return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};
window.markPaid=()=>{paid=true};location.hash='payroll?month=2026-11&employee=a';
}'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM'),args=['--no-sandbox'])
    for width in [375,1440]:
        page=browser.new_page(viewport={'width':width,'height':900});page.set_default_timeout(7000)
        errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
        page.set_content(html);page.evaluate(mock);page.add_script_tag(content=code('app.mjs'),type='module')
        page.wait_for_selector('#salaryCalc');page.locator('#salaryCalc [name=actual]').fill('20')
        page.wait_for_function("document.querySelector('#payResult h3')?.textContent==='Предварительный расчёт'")
        assert page.locator('#payCommit').is_enabled()
        assert page.evaluate("calls.some(x=>x.body?.actual?.[0]===20 && !x.body.save)")
        page.locator('#payCommit').click();page.wait_for_function("calls.some(x=>x.body?.save && x.body.actual[0]===20)")
        page.wait_for_function("document.querySelector('#payResult')?.textContent.includes('Сохранённое начисление')")
        statement=page.locator('[data-pay-statement]');statement.locator('summary').click()
        statement.get_by_text('Фактически выдано',exact=False).wait_for();assert statement.get_by_text('Предыдущий месяц',exact=False).is_visible()
        history=page.locator('[data-pay-history]');history.locator('summary').click();history.get_by_text('Начисление сохранено').wait_for()
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), page.evaluate("[innerWidth,document.documentElement.scrollWidth,[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+2).slice(0,20).map(e=>[e.tagName,e.className,e.id,Math.round(e.getBoundingClientRect().right)])]")
        page.evaluate("markPaid();location.hash='timesheet';")
        # Return through navigation to get paid state afresh; avoid mock HR view.
        page.evaluate("location.hash='payroll?month=2026-11&employee=a&fresh=1'")
        page.wait_for_function("document.querySelector('#salaryCalc')?.textContent.includes('Зарплата выдана')")
        statement=page.locator('[data-pay-statement]');statement.locator('summary').click();statement.get_by_text('Записать доплату или возврат').click()
        form=statement.locator('[data-adjust-form]');form.locator('[name=amount]').fill('1500');form.locator('[name=reason]').fill('Доплата за смену');form.locator('button').click()
        statement.get_by_text('Доплата за смену',exact=False).wait_for();assert page.evaluate("calls.some(x=>x.path==='/plus/payroll-adjustment'&&x.body.cents===150000)")
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), page.evaluate("[innerWidth,document.documentElement.scrollWidth,[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+2).slice(0,20).map(e=>[e.tagName,e.className,e.id,Math.round(e.getBoundingClientRect().right)])]")
        assert not errors,errors
        print('PASS payroll',width,'live preview, commit, personal statement, history, correction',flush=True);page.close()
    browser.close()
