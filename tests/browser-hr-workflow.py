"""Offline acceptance of release 26.11.36 HR workflows.
Uses the real Worker, migrations, SQLite and in-memory object storage. No cloud.
Run with Node 22 on PATH and Python Playwright installed.
"""
import base64,json,os,re,subprocess,sys,time
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
proc=subprocess.Popen(['node','tests/launch-http-fixture.mjs'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
origin=password=None
try:
 deadline=time.time()+45
 while time.time()<deadline:
  line=proc.stdout.readline()
  if not line:
   if proc.poll() is not None:raise RuntimeError('Fixture stopped')
   continue
  match=re.search(r'\{"origin":"([^"]+)","password":"([^"]+)"',line)
  if match:origin,password=match.groups();break
 if not origin:raise RuntimeError('Fixture did not start')
 def login(page,email='owner'):
  page.goto(origin);page.wait_for_function("document.querySelector('#passwordLogin')||document.querySelector('#login:not([hidden])')")
  if page.locator('#passwordLogin').count():page.locator('#passwordLogin').click()
  page.locator('#login [name=email]').fill(email);page.locator('#login [name=password]').fill(password);page.locator('#login button[type=submit]').click();page.wait_for_selector('#desktopNav',state='attached',timeout=20000);page.wait_for_timeout(350)
 def route(page,value,selector):
  page.evaluate('(r)=>location.hash=r','#'+value);page.wait_for_selector(selector,timeout=20000)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CACTUS_CHROMIUM'),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
  context=browser.new_context(viewport={'width':1440,'height':1000},permissions=['camera'])
  page=context.new_page();page.set_default_timeout(25000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  login(page)
  # A text form becomes a case, a real camera frame becomes a PDF, then it is routed and signed.
  route(page,'documents/hr-memo','#hrCompose');page.locator('[name=ТЕМА]').fill('Проверка документооборота');page.locator('[name=ТЕКСТ]').fill('Бумажный документ, скан и свободная передача.');page.locator('#hrCompose button[type=submit]').click();page.wait_for_selector('#openScanner');case_id=page.url.rsplit('/',1)[-1]
  page.locator('#openScanner').click();page.wait_for_function("document.querySelector('.hr-scan-dialog video')?.readyState>=2");page.locator('[data-capture]').click();page.wait_for_selector('[data-add]');page.locator('[data-filter="mono"]').click();page.locator('[data-add]').click();page.locator('[data-save]').click();page.wait_for_selector('.hr-version-tabs button');page.wait_for_function("document.querySelector('#scanPreviewFrame')?.src.startsWith('blob:')")
  page.locator('#sendDocument [name=recipientId]').select_option('demo-v24-deputy');page.locator('#sendDocument [name=note]').fill('Проверь подпись');page.locator('#sendDocument button').click();page.wait_for_function("document.querySelector('.hr-history')?.innerText.includes('Документ передан')")
  page.locator('#commentDocument [name=body]').fill('Скан читается.');page.locator('#commentDocument button').click();page.wait_for_function("document.querySelector('.hr-comments')?.innerText.includes('Скан читается')")
  for action,label in [('check','Проверен'),('approve','Согласован'),('sign','Подписан')]:
   page.locator('[data-doc-action='+action+']').click();page.wait_for_function("t=>document.querySelector('.hr-document-status')?.innerText.includes(t)",arg=label)
  version=page.locator('[data-version]').first.get_attribute('data-version')
  pdf=page.evaluate("async path=>{const r=await fetch(path);return {status:r.status,bytes:Array.from(new Uint8Array(await r.arrayBuffer()).slice(0,5))}}",'/api/documents/cases/'+case_id+'/versions/'+version);assert pdf['status']==200 and bytes(pdf['bytes'])==b'%PDF-',pdf
  # Annual request, approval, exact prefill and a linked transfer.
  route(page,'vacation-register?year=2027&view=days','#vacationGrid');page.locator('#openVacationRequest').click();page.locator('#vacationRequest [name=employeeId]').select_option('demo-v24-picker');page.locator('#vacationRequest [name=starts]').fill('2027-03-10');page.locator('#vacationRequest [name=ends]').fill('2027-03-16');page.locator('#vacationRequest button[type=submit]').click();page.wait_for_selector('#vacStatusChange',state='attached');page.locator('#vacStatusChange').select_option('approved');page.locator('#vacStatusApply').click();page.wait_for_selector('a:text-is("Заявление")');assert page.locator('.vac-cell.approved').count()==7
  page.locator('a:text-is("Заявление")').click();page.wait_for_function("document.querySelector('#field_ДАТА_С')?.value==='2027-03-10'");assert page.locator('#hrEmployee').input_value()=='demo-v24-picker' and page.locator('#field_ДНЕЙ').input_value()=='7';assert 'осталось 29' in page.locator('#hrPrefill').inner_text();page.locator('#hrCompose button[type=submit]').click();page.wait_for_selector('#openScanner')
  route(page,'vacation-register?year=2027','[data-vacation]');page.locator('[data-vacation]').first.click();page.locator('a:text-is("Оформить перенос")').click();page.wait_for_function("document.querySelector('#field_СТАРАЯ_ДАТА_С')?.value==='2027-03-10'");page.locator('#field_НОВАЯ_ДАТА_С').fill('2027-05-10');page.locator('#field_НОВАЯ_ДАТА_ПО').fill('2027-05-16');page.locator('#field_НОВАЯ_ДАТА_ПО').dispatch_event('change');assert page.locator('#field_ДНЕЙ').input_value()=='7';page.locator('#hrCompose button[type=submit]').click();page.wait_for_selector('#openScanner');transfer_id=page.url.rsplit('/',1)[-1]
  png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');page.locator('#scanFile').set_input_files({'name':'signed.png','mimeType':'image/png','buffer':png});page.wait_for_selector('[data-add]');page.locator('[data-add]').click();page.locator('[data-save]').click();page.wait_for_selector('.hr-version-tabs button');page.locator('#sendDocument [name=recipientId]').select_option('demo-v24-deputy');page.locator('#sendDocument button').click();page.wait_for_selector('[data-doc-action=approve]');page.locator('[data-doc-action=approve]').click();page.wait_for_function("document.querySelector('.hr-document-status')?.innerText.includes('Согласован')")
  register=page.evaluate("fetch('/api/hr/vacation-register?year=2027').then(r=>r.json())");periods=next(x for x in register['rows'] if x['id']=='demo-v24-picker')['periods'];assert any(x['status']=='cancelled' for x in periods) and any(x['status']=='approved' and x['starts']=='2027-05-10' for x in periods);assert len(register['history'])>=3
  # Owner can create an independent reusable text form.
  route(page,'document-templates','#hrTemplateEditor');page.locator('#newHrTemplate').click();page.locator('#hrTemplateForm [name=title]').fill('Материальная помощь');page.locator('#hrTemplateBody').fill('Заявление\n\nПрошу оказать помощь.\n\n');page.locator('[data-placeholder=ФИО]').click();page.locator('#hrTemplateForm button[type=submit]').click();page.wait_for_function("location.hash.startsWith('#document-templates/hr_')")
  assert not errors,errors;context.close()
  # The recipient's real inbox opens this exact document, not a generic notice centre.
  recipient=browser.new_context(viewport={'width':1440,'height':900});r=recipient.new_page();r.set_default_timeout(25000);login(r,'deputy');route(r,'notifications','#noticeRows');notice=r.locator('a[href="#paperwork/'+case_id+'"]');notice.wait_for();notice.click();r.wait_for_selector('#openScanner');assert r.url.endswith('#paperwork/'+case_id);recipient.close()
  # Mobile layouts and camera teardown on navigation.
  mobile=browser.new_context(viewport={'width':375,'height':812},is_mobile=True,has_touch=True,permissions=['camera']);m=mobile.new_page();m.set_default_timeout(25000);m_errors=[];m.on('pageerror',lambda e:m_errors.append(str(e)));login(m)
  for value,selector in [('documents/hr-vacation','#hrCompose'),('paperwork','#hrCaseRows'),('vacation-register?year=2027&view=days','#vacationGrid'),('document-templates','#hrTemplateEditor'),('paperwork/'+case_id,'#openScanner')]:
   route(m,value,selector);assert m.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),value
  action_layout=m.evaluate("""()=>{const bar=document.querySelector('.hr-document-actions'),items=[...bar.children];return {display:getComputedStyle(bar).display,columns:getComputedStyle(bar).gridTemplateColumns.split(' ').length,items:items.map(x=>({width:x.getBoundingClientRect().width,height:x.getBoundingClientRect().height,overflow:x.scrollWidth-x.clientWidth}))}}""")
  assert action_layout['display']=='grid' and action_layout['columns']==2,action_layout
  assert all(x['width']>=110 and x['height']>=44 and x['overflow']<=1 for x in action_layout['items']),action_layout
  m.locator('#openScanner').click();m.wait_for_function("document.querySelector('.hr-scan-dialog video')?.readyState>=2");m.locator('[data-close]').click();assert m.locator('.hr-scan-dialog').count()==0
  route(m,'paperwork','#hrCaseRows');assert m.locator('.hr-scan-dialog').count()==0
  assert not m_errors,m_errors;mobile.close();browser.close()
 print('PASS HR browser: camera/PDF/routing/signing, annual leave/transfer, templates, mobile 375px',flush=True)
finally:
 proc.terminate()
 try:proc.wait(timeout=8)
 except subprocess.TimeoutExpired:proc.kill();proc.wait()
