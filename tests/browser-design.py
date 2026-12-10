"""Geometry, contrast and keyboard regression for the actual shared CSS/modules.
Run CACTUS_CHROMIUM=/usr/bin/chromium python tests/browser-design.py.
No real account or network required. A fixture exercises the shared components.
"""
from pathlib import Path
import os,re
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

public=Path(__file__).resolve().parents[1]/'public'
index=(public/'index.html').read_text()
css='\n'.join((public/urlsplit(path).path.lstrip('/')).read_text() for path in re.findall(r'<link rel="stylesheet" href="(/[^"]+)"',index))
fixture='''<!doctype html><html lang="ru" data-theme="night" data-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color"><meta name="color-scheme"><style>'''+css+'''</style></head><body><main class="container"><section class="panel section" id="fixture"><h2>Проверка интерфейса</h2><form id="form"><div class="row"><label class="lab">Сотрудник<input id="field" placeholder="Выбрать сотрудника"></label><label class="lab">Подразделение<select id="dept" name="dept" required><option value="" disabled selected>Выбрать</option><optgroup label="Склад"><option value="a">Приёмка</option><option value="b" disabled>Закрытый склад</option><option value="c">Отгрузка</option><option value="e" hidden>Скрытый</option></optgroup></select></label><button type="button" class="primary" id="primary">Сохранить</button></div><button type="button" id="edit" aria-label="Переименовать">✎</button><fieldset id="fs"><label>Доступ<select id="scope"><option>Открыт</option><option>Закрыт</option></select></label></fieldset><div id="error" class="error" role="alert"></div><div class="summary-scroll"><table style="min-width:710px"><thead><tr><th>Сотрудник</th><th>Сумма</th></tr></thead><tbody><tr><td>Анна</td><td>500 ₽</td></tr></tbody></table></div></form><button type="button" id="modalOpen">Открыть окно</button></section><dialog class="panel" id="modal"><div class="row between"><h2>Проверка окна</h2><button type="button" id="close" aria-label="Закрыть">×</button></div><label class="lab">Месяц<select id="modalSelect"><option>Январь</option><option>Февраль</option></select></label><p>Окно должно оставаться в пределах экрана.</p></dialog></main></body></html>'''
# Modules have no imports. Evaluate their implementation unchanged except ESM exports.
controls=(public/'ui-controls.mjs').read_text().replace('export function ','function ')
primitives=(public/'ui-primitives.mjs').read_text().replace('export function ','function ')
bootstrap='''(()=>{'''+controls+'''\ninstallControls();})();(()=>{'''+primitives+'''\ninstallPrimitives();})();document.querySelector('#modalOpen').onclick=()=>document.querySelector('#modal').showModal();document.querySelector('#close').onclick=()=>document.querySelector('#modal').close();window.changes=0;document.querySelector('#dept').addEventListener('change',()=>changes++);'''
contrast='''(selector)=>{const el=document.querySelector(selector),s=getComputedStyle(el);function rgb(c){const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');ctx.fillStyle=c;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);}const lum=c=>rgb(c).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);const a=lum(s.color),b=lum(s.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':375,'height':850},reduced_motion='reduce')
    page.set_default_timeout(7000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(fixture);page.add_script_tag(content=bootstrap)
    dept=page.locator('#dept+.cl-select-trigger');dept.wait_for()
    # Required, grouped, hidden and disabled options, keyboard navigation and native payload.
    assert not page.locator('#form').evaluate('(f)=>f.checkValidity()')
    assert dept.get_attribute('aria-invalid')=='true'
    dept.press('Enter');assert page.get_by_role('option',name='Скрытый').count()==0
    assert page.get_by_role('option',name='Закрытый склад').get_attribute('aria-disabled')=='true'
    dept.press('End');dept.press('Enter');assert page.locator('#dept').input_value()=='c'
    assert page.evaluate('new FormData(document.querySelector("#form")).get("dept")')=='c'
    assert page.evaluate('changes')==1
    dept.press('Enter');dept.press('Home');dept.press('Enter');assert page.locator('#dept').input_value()=='a'
    page.locator('#form').evaluate('(f)=>f.reset()');assert dept.inner_text()=='Выбрать'
    page.locator('#fs').evaluate('(f)=>f.disabled=true');assert page.locator('#scope+.cl-select-trigger').get_attribute('aria-disabled')=='true'
    page.locator('#fs').evaluate('(f)=>f.disabled=false');assert page.locator('#scope+.cl-select-trigger').get_attribute('aria-disabled')=='false'
    assert page.locator('#edit svg').count()==1
    assert page.locator('#edit').get_attribute('aria-label')=='Переименовать'
    assert page.locator('.summary-scroll').get_attribute('tabindex')=='0'
    for theme in ['night','mint','ocean','dusk','glass']:
        page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
        for width in [360,375,430,768,1440]:
            page.set_viewport_size({'width':width,'height':850});page.evaluate('window.scrollTo(0,0)')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(theme,width)
            dims=page.evaluate('''()=>['#field','#dept+.cl-select-trigger','#primary'].map(x=>document.querySelector(x).getBoundingClientRect().height)''')
            assert min(dims)>=43,(theme,width,dims)
            if width>=768: assert max(dims)-min(dims)<=2,(theme,width,dims)
            assert page.evaluate(contrast,'#primary')>=4.5,(theme,width,page.evaluate(contrast,'#primary'))
            page.locator('#modalOpen').click();d=page.locator('#modal');d.wait_for();r=d.bounding_box();assert r['x']>=0 and r['y']>=0 and r['x']+r['width']<=width+1 and r['y']+r['height']<=851,(theme,width,r)
            if width in [375,1440]:
                modal_trigger=page.locator('#modalSelect+.cl-select-trigger');modal_trigger.click();pop=page.get_by_role('listbox',name='Месяц');pop.wait_for();r=pop.bounding_box();assert r['x']>=0 and r['y']>=0 and r['x']+r['width']<=width+1 and r['y']+r['height']<=851,(theme,width,r)
                modal_trigger.press('Escape');assert not pop.is_visible() and d.is_visible()
            page.locator('#close').click();assert not d.is_visible()
        print('PASS design',theme,'5 widths, contrast, dialog bounds, select overlay',flush=True)
    assert page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--cl-duration").trim()')=='0ms'
    assert not errors,errors
    browser.close()
