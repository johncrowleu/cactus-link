"""Browser smoke for payroll views using synthetic responses, no real cloud data.
CACTUS_CHROMIUM=/usr/bin/chromium python tests/browser-motivation-ai.py
"""
from pathlib import Path
import re, base64, posixpath, os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
    s=(root/name).read_text()
    if name=='motivation-pdf.mjs':
        # Browser UI smoke uses a fake PDF.js response. Real PDF.js is checked on deployment.
        fake="export const GlobalWorkerOptions={};export function getDocument(){return {promise:Promise.resolve({numPages:1,getPage:async()=>({getTextContent:async()=>({items:[{str:'График 5/2, 8 часов. Фиксированный оклад 50000 рублей. Сборка заказов 5 рублей за штуку.',transform:[1,0,0,10,0,10],height:10,width:400}]}),cleanup(){}})}),destroy:async()=>{}}}"
        s=s.replace("'/pdf-runtime-4.10.38/pdf.mjs'", "'data:text/javascript;base64,"+base64.b64encode(fake.encode()).decode()+"'")
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>')
html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html)
html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
mock=r'''()=>{
const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canChat:true,canTasks:true,canDirectory:true,theme:'glass'};
const employees=[{id:'a',name:'Анна',department:'Склад',active:true},{id:'b',name:'Борис',department:'Склад',active:true}];let config=null,draft=null,final=null,locked=false,templates=[];
const norm=c=>({...c,baseCents:c.base*100,normMinutes:c.normHours*60,metrics:c.metrics.map(m=>({...m,bonusCents:m.bonus*100,tiers:m.tiers?.map(t=>({...t,bonusCents:t.bonus*100}))}))});
const calculate=v=>{const metrics=config.metrics.map((m,i)=>{const actual=v.actual[i],conditionActual=v.conditions[JSON.stringify([m.condition.toLowerCase(),'%',m.period||'month'])]??v.conditions[m.condition],matchedTier=m.tiers.find(t=>(t.minOpen?conditionActual>t.min:conditionActual>=t.min)&&(t.max==null||(t.maxOpen?conditionActual<t.max:conditionActual<=t.max)));return {...m,actual,conditionActual,matchedTier,earned:Math.round(actual*matchedTier.bonusCents)}});const adjustments=v.adjustments.map(a=>({...a,amountCents:a.amount*100})),bonusCents=adjustments.filter(a=>a.kind==='bonus').reduce((n,a)=>n+a.amountCents,0),deductionCents=adjustments.filter(a=>a.kind==='deduction').reduce((n,a)=>n+a.amountCents,0),gross=config.baseCents+metrics.reduce((n,m)=>n+m.earned,0)+bonusCents-deductionCents;return {config,metrics,minutes:9600,base:config.baseCents,gross,computed:gross,advance:0,payout:gross,bonusCents,deductionCents,bonus:bonusCents/100,deduction:deductionCents/100,adjustments,reason:'',override:null}};
window.calls=[];window.aiMode='ok';window.confirm=()=>true;window.lockMonth=()=>{locked=true;};window.fetch=async(path,opts)=>{path=String(path).replace(/^\/api/,'');const route=path.split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};calls.push({path,body:v});if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{},onboarding:{version:1,status:'completed'}};else if(route==='/plus/payroll-templates'){d={id:'preset-new',name:v.name,config:norm(v.config)};templates.push(d);}else if(route==='/plus/motivation-ai'){await new Promise(r=>setTimeout(r,350));if(window.aiMode==='error')return new Response(JSON.stringify({error:'Тестовая ошибка AI'}),{status:503,headers:{'Content-Type':'application/json'}});d={baseKnown:true,config:{position:'Сборщик',mode:'workdays',baseCents:5000000,normMinutes:0,metrics:[{name:'Сборка заказов, шт',unit:'шт',mode:'unit',bonusCents:500,target:1,cap:100}]},evidence:[{label:'Основная оплата',source:'Оклад 50 000 рублей'}],warnings:[],sourceText:'Оклад 50 000 рублей. Сборка: 5 рублей за заказ.'};if(window.aiMode==='semantic'){d.config.metrics[0].name='Подготовленные заказы для сборки';const c=v.catalog.find(x=>x.name==='Сборка заказов, штуки');d.catalogSuggestions=[{from:d.config.metrics[0].name,fromUnit:'шт',period:'month',toId:c.id}];}if(window.aiMode==='unmatched'){d.config.metrics[0].name='Неизвестная складская операция';d.config.baseCents=6100000;}if(window.aiMode==='unknown'){d.baseKnown=false;d.warnings=['Не удалось определить оклад'];}}else if(route==='/plus/motivations'){config=norm(v.rows[0].config);d={count:1};}else if(route==='/plus/payroll'){if(v){d=calculate(v);if(v.draft)draft={employee_id:'a',calculation:d,updated_at:5};if(v.save){final={employee_id:'a',calculation:d,updated_at:6};draft=null;}}else d={month:'2026-11',locked,calendar:{verified:true,plannedDays:20,plannedMinutes:9600},employees,motivations:config?[{employee_id:'a',config,updated_at:1}]:[],calculations:final?[final]:[],drafts:draft?[draft]:[],templates,advances:[],salary:[],time:[{employee_id:'a',minutes:9600,mark:''}],paidIds:[]};}else if(route==='/plus/payments')d={rows:[]};else if(route==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}});};location.hash='payroll-staff?month=2026-11&employee=a';
}'''
mock=mock.replace("theme:'glass'","theme:'"+os.environ.get('CACTUS_THEME','glass')+"'")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [375,1440]:
  page=browser.new_page(viewport={'width':width,'height':900});page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html);page.evaluate(mock);page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('#payMotivation',state='attached');page.evaluate("document.documentElement.removeAttribute('data-link-boot');document.getElementById('link-boot')?.remove()");page.wait_for_selector('#payMotivation')
  pdf=str(root.parent/'demo/CACTUS_AI_DEMO.pdf');file=page.locator('[data-ai-file]');button=page.locator('[data-ai-open]');status=page.locator('[data-ai-status]');form=page.locator('#motivationForm');base=form.locator('[name=base]')
  assert page.locator('.pay-ai-dialog').count()==0
  assert 'до 5 МБ' in page.locator('#payMotivationUpload').inner_text()
  before=page.evaluate("calls.filter(x=>x.path==='/plus/motivation-ai').length")
  file.set_input_files({'name':'oversize.pdf','mimeType':'application/pdf','buffer':b'%PDF-'+b' '*(5*1024*1024-4)})
  assert status.inner_text()=='PDF больше 5 МБ.'
  assert page.evaluate("calls.filter(x=>x.path==='/plus/motivation-ai').length")==before
  file.set_input_files({'name':'limit.pdf','mimeType':'application/pdf','buffer':b'%PDF-'+b' '*(5*1024*1024-5)})
  page.wait_for_function("document.querySelector('[data-ai-status]').textContent==='Условия перенесены в форму.'")
  assert page.evaluate("calls.filter(x=>x.path==='/plus/motivation-ai').at(-1).body.pages.length")==1
  # File picker action starts recognition, no additional confirmation screen.
  page.locator('#payMotivation').evaluate('(el)=>el.open=false');assert button.is_visible()
  with page.expect_file_chooser() as chooser:button.click()
  chooser.value.set_files(pdf);page.wait_for_function("document.querySelector('[data-ai-open]').disabled");assert button.is_disabled()
  page.wait_for_function("document.querySelector('[data-ai-status]').textContent==='Условия перенесены в форму.'");assert page.locator('#payMotivation').evaluate('(el)=>el.open');assert base.input_value()=='50000';assert form.locator('.metric-row').count()==1;assert form.locator('[name=metricName]').input_value()=='Сборка заказов, штуки';assert page.evaluate("!calls.some(x=>x.path==='/plus/motivations')")
  assert form.locator('[name=motivationPosition]').input_value()=='Сборщик'
  assert form.locator('[name=mode] option:checked').inner_text()=='Месячный оклад'
  assert not form.locator('.pay-ai-warnings').count()
  assert not page.locator('#payNormNote').is_visible()
  # The main editor stays compact; evidence is still accessible without overlays.
  more=page.locator('#payTemplateMore');info=more.locator('.pay-ai-information');assert not more.evaluate('el=>el.open')
  assert not info.is_visible();assert not page.locator('#payImportPanel').is_visible();assert not page.locator('#payPresetNote').is_visible()
  summary=more.locator(':scope > summary');summary.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})");page.wait_for_timeout(300)
  y=page.evaluate('scrollY');summary.click();page.wait_for_timeout(300);assert abs(page.evaluate('scrollY')-y)<5,(width,y,page.evaluate('scrollY'))
  assert info.is_visible();assert not info.evaluate('el=>el.open');info.locator(':scope > summary').click();info.get_by_text('Сопоставление показателей',exact=True).click();assert info.get_by_text('Сборка заказов, шт',exact=False).is_visible()
  info.get_by_text('Источник: строки документа',exact=True).click();assert info.get_by_text('Оклад 50 000 рублей',exact=True).is_visible()
  # Empty template name is a local validation message, not a page jump.
  button_template=more.locator('#paySavePreset');button_template.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})");page.wait_for_timeout(300);y=page.evaluate('scrollY');button_template.click();page.wait_for_timeout(300);assert abs(page.evaluate('scrollY')-y)<5,(width,y,page.evaluate('scrollY'));assert 'Укажи название' in more.locator('#payTemplateStatus').inner_text()
  # Simulate a failing save: an off-screen error must be dismissible and must not scroll the page.
  page.evaluate("window.oldFetch=window.fetch;window.fetch=async (url,opts)=>String(url).includes('/plus/payroll-templates')?new Response(JSON.stringify({error:'Ошибка сохранения шаблона'}),{status:400,headers:{'Content-Type':'application/json'}}):oldFetch(url,opts)")
  more.locator('#payPresetName').fill('Тест шаблона');button_template.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})");page.wait_for_timeout(300);y=page.evaluate('scrollY');button_template.click();page.locator('#error.cl-error-floating').wait_for();assert abs(page.evaluate('scrollY')-y)<5,(width,y,page.evaluate('scrollY'));page.locator('.cl-error-dismiss').click();assert not page.locator('#error').is_visible();page.evaluate('window.fetch=oldFetch')
  button_template.click();page.wait_for_function("document.querySelector('#payTemplateStatus').textContent.includes('сохранён')");assert more.evaluate('el=>el.open');assert page.locator('#payPreset').input_value()=='preset-new'
  # Collapse via normal disclosure, not an overlay. No horizontal overflow.
  summary.click();assert not more.evaluate('el=>el.open');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')

  page.evaluate("window.aiMode='semantic'");file.set_input_files(pdf);page.wait_for_function("document.querySelector('[data-ai-status]').textContent==='Условия перенесены в форму.'");assert form.locator('[name=metricName]').input_value()=='Сборка заказов, штуки'
  # Unknown identities are held for an individual selection, not imported automatically.
  page.evaluate("window.aiMode='unmatched'");file.set_input_files(pdf);page.wait_for_function("document.querySelector('[data-ai-status]').textContent==='Уточни соответствия показателей.'")
  assert base.input_value()=='50000';pending=page.locator('#payMotivation > .pay-ai-inline-review');assert pending.is_visible()
  commit=pending.get_by_role('button',name='Перенести в мотивацию');assert commit.is_disabled()
  pending.locator('select').select_option(label='Сборка заказов, штуки (шт.)');assert commit.is_enabled();commit.click()
  assert base.input_value()=='61000';assert form.locator('[name=metricName]').input_value()=='Сборка заказов, штуки';assert not pending.is_visible()
  page.evaluate("window.aiMode='ok'");file.set_input_files(pdf);page.wait_for_function("document.querySelector('[data-ai-status]').textContent==='Условия перенесены в форму.'")
  # Failure preserves current draft; same filename can be chosen again.
  page.evaluate("window.aiMode='error'");file.set_input_files(pdf);page.wait_for_function("!document.querySelector('[data-ai-open]').disabled");assert base.input_value()=='50000';assert status.inner_text()!='Условия перенесены в форму.'
  # Concurrent manual edits must not be overwritten.
  page.evaluate("window.aiMode='ok'");file.set_input_files(pdf);page.wait_for_function("document.querySelector('[data-ai-open]').disabled");base.fill('51000');page.wait_for_function("!document.querySelector('[data-ai-open]').disabled");assert base.input_value()=='51000';assert 'не применён' in status.inner_text()
  # Unknown base remains empty, warning stays on the ordinary editor.
  page.evaluate("window.aiMode='unknown'");file.set_input_files(pdf);page.wait_for_function("document.querySelector('[data-ai-status]').textContent.includes('Частичный результат')");assert base.input_value()=='';assert form.locator('.pay-ai-warnings').is_visible();assert not form.locator('[name=mode]').input_value()
  page.evaluate("window.aiMode='ok'");file.set_input_files(pdf);page.wait_for_function("document.querySelector('[data-ai-status]').textContent==='Условия перенесены в форму.'");assert base.input_value()=='50000';assert form.locator('.pay-ai-warnings').count()==0;assert form.locator('[name=mode]').locator('..').locator('.cl-select-trigger').inner_text()=='Месячный оклад'
  page.screenshot(path=f'/tmp/link54-ai-{width}.png');assert page.evaluate("!calls.some(x=>x.path==='/plus/motivations')");form.locator('[type=submit]').click();page.wait_for_function("calls.some(x=>x.path==='/plus/motivations')");assert page.evaluate("calls.find(x=>x.path==='/plus/motivations').body.rows[0].config.base===50000");assert page.evaluate("calls.find(x=>x.path==='/plus/motivations').body.rows[0].config.position==='Сборщик'");assert not errors,errors;print('PASS actual payroll view, mocked API, direct upload -> editable draft -> explicit save; failure, concurrent edits, unknown base',width,flush=True);page.close()
 browser.close()
