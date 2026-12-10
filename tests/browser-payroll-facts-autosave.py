"""Synthetic browser checks for real autosave states, validation and grid navigation."""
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
        page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce')
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<style>'+(root/'cactus-bundle.css').read_text()+'</style><section id="payMetricsPanel"></section>')
        page.evaluate('''async inputUrl=>{const {createFactsPanel}=await import(inputUrl);const employees=[{id:'a',name:'Анна',department:'Склад'},{id:'b',name:'Борис',department:'Склад'}];const config={metrics:[{name:'Сборка',unit:'шт.',mode:'unit',target:1,bonusCents:150,cap:100}]};const configs=new Map([['a',config],['b',config]]),records=new Map(),calls=[];let version=0;window.calls=calls;window.failNext=false;window.hold=false;window.held=null;const ctx={esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),error:e=>{throw e}};window.panel=createFactsPanel(document.getElementById('payMetricsPanel'),{ctx,month:'2026-11',employees,configs,records,lastFor:()=>null,paid:new Set(),versionFor:()=>1,onSave:async rows=>{calls.push(structuredClone(rows));if(window.hold)await new Promise(resolve=>window.held=resolve);if(window.failNext){window.failNext=false;throw Error('Сервер временно недоступен');}const stamp=++version;return {count:rows.length,rows:rows.map(r=>({employee_id:r.id,updated_at:stamp}))};}});panel.render();}''',"data:text/javascript;base64,"+base64.b64encode(code('views/payroll-facts-panel.mjs').encode()).decode())
        first,second=page.locator('input[aria-label="Анна · Сборка"]'),page.locator('input[aria-label="Борис · Сборка"]')
        first.fill('0');page.wait_for_function('window.calls.length===1');page.wait_for_function("document.querySelector('[data-facts-status]').dataset.state==='saved'")
        assert page.evaluate('window.calls[0][0].changes[0].value')==0
        assert 'Нулевой результат' in first.locator('xpath=..').inner_text()
        first.fill('');page.wait_for_function('window.calls.length===2');page.wait_for_function("document.querySelector('[data-facts-status]').dataset.state==='saved'");assert page.evaluate('window.calls[1][0].changes[0].value') is None
        assert 'Пусто' in first.locator('xpath=..').inner_text()
        first.fill('abc');page.wait_for_function("document.querySelector('input[aria-label=\"Анна · Сборка\"]').getAttribute('aria-invalid')==='true'");page.wait_for_timeout(150);assert page.evaluate('window.calls.length')==2
        assert first.get_attribute('aria-invalid')=='true';assert 'Проверь число' in first.locator('xpath=..').inner_text()
        first.fill('1');first.press('ArrowDown');page.wait_for_function("document.activeElement===document.querySelector('input[aria-label=\"Борис · Сборка\"]')")
        second.fill('2');page.wait_for_function('window.calls.length===3')
        page.evaluate('window.failNext=true');second.fill('3');page.wait_for_function("document.querySelector('[data-facts-status]').dataset.state==='error'")
        assert 'Сервер временно недоступен' in page.locator('[data-facts-status]').inner_text();assert page.locator('[data-facts-retry]').is_visible()
        page.locator('[data-facts-retry]').click();page.wait_for_function("document.querySelector('[data-facts-status]').dataset.state==='saved'")
        page.evaluate('window.hold=true');first.fill('10');page.wait_for_function('window.calls.length===6');first.fill('20');page.wait_for_timeout(800);page.evaluate('window.hold=false;window.held()')
        page.wait_for_function("window.calls.length===7 && window.calls[6][0].changes[0].value===20")
        page.wait_for_function("document.querySelector('[data-facts-status]').dataset.state==='saved'")
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors
        print('PASS facts autosave, failure retry, zero/empty, arrows and queued edits',width,flush=True)
        page.close()
    browser.close()
