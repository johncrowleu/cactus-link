"""Browser smoke for the guided payroll constructor; synthetic API only."""
from pathlib import Path
import re, base64, posixpath, os, json, subprocess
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
 const employees=[{id:'a',name:'Анна',department:'Операции',active:true}];let config=legacy?{mode:'prorated',baseCents:5000000,normMinutes:9000,metrics:[]}:null;
 window.calls=[];window.confirm=()=>true;window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'');const route=path.split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};calls.push({path,body:v});
 if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{},onboarding:{version:1,status:'completed'}};
 else if(route==='/plus/payroll'&&!v)d={month:'2026-11',locked:false,calendar:{verified:true,plannedDays:20,plannedMinutes:9600},employees,motivations:config?[{employee_id:'a',config,updated_at:1}]:[],calculations:[],advances:[],salary:[],time:[],paidIds:[]};
 else if(route==='/plus/motivations'){const c=v.rows[0].config;config={mode:c.mode,baseCents:c.base*100,normMinutes:c.normHours*60,metrics:c.metrics.map(m=>({...m,bonusCents:m.bonus*100,tiers:m.tiers?.map(t=>({...t,bonusCents:t.bonus*100}))}))};d={count:1};}
 else if(route==='/plus/payroll'&&v)d={minutes:0,base:0,gross:0,payout:0,advance:0,metrics:[],bonus:0,deduction:0};else if(route==='/plus/payments')d={rows:[]};else if(route==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}});};location.hash='payroll-staff?month=2026-11&employee=a';}'''
mock=mock.replace("theme:'glass'","theme:'"+os.environ.get('CACTUS_THEME','glass')+"'")

def field(name,value): page.locator('#payWizardBody [name='+name+']').fill(str(value))
def tier(index,lo,hi,price):
    r=page.locator('[data-guided-tier]').nth(index)
    r.locator('[name=tierMin]').fill(str(lo))
    if hi is not None:r.locator('[name=tierMax]').fill(str(hi))
    r.locator('[name=tierBonus]').fill(str(price))
    return r

def start(option,name,unit='шт.',condition=None):
    page.locator('#payRuleOpen').click()
    if option in ('addBonus','addProgressive','addRatio'):
        page.locator('#more').click()
    page.locator('#'+option).click()
    assert page.locator('#payWizardStep').inner_text().startswith('Шаг 2 из 4')
    field('name',name);field('unit',unit)
    if condition:field('condition',condition)
    page.locator('#payWizardNext').click()
    assert page.locator('#payWizardStep').inner_text().startswith('Шаг 3 из 4')

def finish(sample=None,expected=None):
    page.locator('#payWizardNext').click()
    assert page.locator('#payWizardStep').inner_text().startswith('Шаг 4 из 4'),page.locator('#payRuleMenu').inner_text()
    if sample is not None:field('sampleActual',sample)
    if expected is not None:assert expected in page.locator('#payGuidedResult').inner_text()
    page.locator('#payRuleMenu').screenshot(path=f'/tmp/pay29-check-{width}.png',animations='disabled')
    page.locator('#payWizardNext').click()
    assert not page.locator('#payRuleMenu').is_visible()

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [320,375,1440]:
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce');page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html);page.evaluate(mock,False);page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('#payMotivation');page.locator('[name=base]').fill('55000')
  page.locator('#payRuleOpen').click();assert page.locator('.pay-wizard-choice:visible').count()==6
  page.locator('#payRuleMenu').screenshot(path=f'/tmp/pay29-wizard-{width}.png',animations='disabled')
  page.locator('#more').click();page.locator('#payWizardBack').click();assert page.locator('#addMetric').is_visible();page.locator('#payWizardCancel').click();assert page.locator('.metric-row').count()==0
  start('addMetric','Комплектация');field('bonus','0.1');finish('100','10')
  page.locator('.metric-summary').first.click();rule=page.locator('.metric-row[open]');rule.locator('[name=metricBonus]').fill('99');rule.locator('.metric-cancel').click();assert page.locator('[name=metricBonus]').first.input_value()=='0.1'
  page.locator('#payRuleOpen').click();page.keyboard.press('Escape');assert not page.locator('#payRuleMenu').is_visible()
  start('addTierKpi','Сборка');tier(0,10000,None,.5);page.locator('#payGuidedAddTier').click();tier(1,20000,None,1);page.locator('#payGuidedAddTier').click();tier(2,30000,None,1.5);finish('30000','45')
  start('addProgressive','Прогрессивная');tier(0,0,None,1);finish('100','100')
  start('addBonus','Точки','точек');tier(0,15,50,5000);finish('30','5')
  start('addBand','Ошибки в документах, %','%');tier(0,0,0,7000);tier(1,0,3,2000);tier(2,3,None,-4000);finish('0','7')
  page.locator('.metric-summary').nth(4).click();rule=page.locator('.metric-row[open]');assert rule.locator('[name=tierBonus]').nth(2).input_value()=='-4000';rule.locator('.tier-row').nth(1).locator('button').click();rule.locator('.metric-cancel').click();assert page.locator('.metric-row').nth(4).locator('.tier-row').count()==3
  start('addRatio','Выполнение плана','%');field('bonus',10000);finish('80','8')
  start('addCondition','Приёмка','шт.','Просрочки, %');tier(0,0,0,.3);tier(1,0,10,.2);tier(2,10,None,.1);finish()
  start('addErrors','Контрольный результат');finish('2','0')
  page.locator('#payRuleOpen').click();page.locator('#more').click();page.locator('.pay-wizard-library summary').click();page.locator('#addOperations').click();count=page.locator('.metric-row').count();assert count>8
  page.locator('#payRuleOpen').click();page.locator('#more').click();page.locator('.pay-wizard-library summary').click();page.locator('#addOperations').click();assert page.locator('.metric-row').count()==count
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  page.locator('#motivationForm [type=submit]').click();page.wait_for_function("calls.some(x=>x.body?.rows?.[0]?.config?.metrics?.length>8)");config=page.evaluate("calls.find(x=>x.body?.rows?.[0]?.config?.metrics?.length>8).body.rows[0].config")
  assert config['metrics'][4]['tiers'][2]['bonus']==-4000
  script="""import {normalizeMotivation,calculatePay} from './src/domain/payroll.mjs';import assert from 'node:assert/strict';const c=normalizeMotivation(JSON.parse(process.argv[1]));c.metrics=c.metrics.slice(0,8);const value=[1000,30000,100,30,4,80,10000,2];const r=calculatePay(c,9600,{month:'2026-11',actual:value,conditions:{'Просрочки, %':3}}, {plannedDays:20,plannedMinutes:9600,creditedDays:0,creditedMinutes:0});assert.deepEqual(r.metrics.map(m=>m.earned),[10000,4500000,10000,500000,-400000,800000,200000,0]);const z=calculatePay(c,9600,{month:'2026-11',actual:[0,0,0,14,0,0,0,0],conditions:{'Просрочки, %':0}}, {plannedDays:20,plannedMinutes:9600,creditedDays:0,creditedMinutes:0});assert.equal(z.metrics[3].earned,0);assert.equal(z.metrics[4].earned,700000);"""
  subprocess.run(['node','--input-type=module','-e',script,json.dumps(config,ensure_ascii=False)],cwd=root.parent,check=True)
  assert not errors,errors;print('PASS guided wizard, live examples, signed band, actual server calculation',width,flush=True);page.close()
 browser.close()
