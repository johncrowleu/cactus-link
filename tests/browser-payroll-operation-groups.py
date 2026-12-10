"""Synthetic browser regression for operation entry and read-only earnings report."""
from pathlib import Path
import re, base64, posixpath
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
    s=(root/name).read_text()
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width in [375,1440]:
        page=browser.new_page(viewport={'width':width,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<style>'+ (root/'cactus-bundle.css').read_text()+'</style><section id="payMetricsPanel"></section><section id="payMetricReport"></section>')
        page.evaluate('''async ([inputUrl,reportUrl])=>{const {createFactsPanel}=await import(inputUrl),{drawMetricReport}=await import(reportUrl);const el=id=>document.getElementById(id);const employees=[{id:'a',name:'Анна',department:'Склад'},{id:'b',name:'Борис',department:'Склад'}];const rule=(name,unit='шт.')=>({name,unit,mode:'unit',target:1,bonusCents:150,cap:100});const configs=new Map([['a',{metrics:[rule('Сборка'),rule('Опоздания','%')]}],['b',{metrics:[rule('Приёмка'),rule('Упаковка'),rule('Опоздания','%')]}]]);const records=new Map(),ctx={esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),rub:c=>c/100+' ₽',error:e=>{throw e}};const opts={ctx,month:'2026-11',employees,configs,records,lastFor:()=>null,paid:new Set(),versionFor:()=>1};window.panel=createFactsPanel(el('payMetricsPanel'),{...opts,onSave:async rows=>{for(const r of rows)records.set(r.id,{facts:Object.fromEntries(r.changes.map(f=>[f.key,f]))});drawMetricReport(el('payMetricReport'),{...opts,onInput:()=>{},onPerson:()=>{}});}});panel.render();}''',["data:text/javascript;base64,"+base64.b64encode(code('views/payroll-facts-panel.mjs').encode()).decode(),"data:text/javascript;base64,"+base64.b64encode(code('views/payroll-metric-report.mjs').encode()).decode()])
        assert page.locator('.pay-fact-table').count()==4
        assert page.locator('input[aria-label="Борис · Сборка"]').count()==0
        assert page.locator('input[aria-label="Анна · Приёмка"]').count()==0
        page.locator('input[aria-label="Анна · Сборка"]').fill('20')
        page.locator('input[aria-label="Борис · Приёмка"]').fill('10')
        page.locator('[data-common-toggle]').check()
        page.locator('[data-common-value]').fill('0')
        page.locator('[data-common-comment]').fill('Всё в срок')
        assert page.locator('input[aria-label="Анна · Опоздания"]').count()==0
        page.locator('[data-facts-save]').click()
        page.wait_for_selector('.pay-report-table')
        assert '30 ₽' in page.locator('#payMetricReport').inner_text()
        assert 'Всё в срок' in page.locator('#payMetricReport').inner_text()
        assert 'Не все показатели готовы' in page.locator('#payMetricReport').inner_text()
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert not errors,errors
        print('PASS operation entry, common values, earnings report',width,flush=True);page.close()
    browser.close()
