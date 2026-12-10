"""Real local Worker and SQLite, browser acceptance of vacation statuses and HD."""
import os,re,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
proc=subprocess.Popen(['node','tests/launch-http-fixture.mjs'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
try:
 for line in proc.stdout:
  m=re.search(r'\{"origin":"([^"]+)","password":"([^"]+)"',line)
  if m: origin,password=m.groups();break
 else: raise RuntimeError('No fixture')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='no-preference');page.set_default_timeout(12000)
  page.goto(origin);page.wait_for_selector('#login',state='attached');
  if page.locator('#passwordLogin').is_visible():page.locator('#passwordLogin').click()
  page.locator('#login [name=email]').fill('owner');page.locator('#login [name=password]').fill(password);page.locator('#login button[type=submit]').click();page.wait_for_selector('#desktopNav',state='visible')
  page.evaluate("location.hash='#vacation-register?year=2027&view=days'");page.wait_for_selector('#vacationGrid');page.locator('#openVacationRequest').click();page.locator('#vacationRequest [name=employeeId]').select_option('demo-v24-picker');page.locator('#vacationRequest [name=starts]').fill('2027-03-10');page.locator('#vacationRequest [name=ends]').fill('2027-03-16');page.locator('#vacationRequest button[type=submit]').click();page.wait_for_selector('#vacStatusChange',state='attached');
  for status,count,label in [('approved',7,'Согласован'),('declined',0,'Отклонён'),('requested',0,'На согласовании'),('cancelled',0,'Отменён'),('approved',7,'Согласован')]:
   page.locator('#vacStatusChange').select_option(status);page.locator('#vacStatusApply').click();page.wait_for_function("t=>document.querySelector('.vacation-detail .vacation-status')?.textContent===t",arg=label);assert page.locator('.vac-cell.approved').count()==count;print('PASS status',status,flush=True)
  result=page.evaluate("fetch('/api/hr/vacation-register?year=2027').then(r=>r.json())");row=next(r for r in result['rows'] if r['id']=='demo-v24-picker');assert row['used']==7 and row['remaining']==29;v=row['periods'][0];assert len([h for h in result['history'] if h['vacation_id']==v['id']])>=6
  stale=page.evaluate("async id=>(await fetch('/api/hr/vacations/'+id,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:'cancelled',expectedStatus:'declined'})})).status",v['id']);assert stale==409
  print('PASS history, balance, stale update',flush=True)
  page.evaluate("location.hash='#vacation-register?year=2027&view=year'");page.wait_for_selector('#vacationAnnual');page.locator('#vacationAnnual [data-vacation]').first.click();page.wait_for_selector('#vacStatusChange',state='attached');print('PASS annual view',flush=True)
  page.evaluate("location.hash='#tasks'");page.wait_for_selector('#openNewTask');page.evaluate("()=>{let r=document.documentElement;r.dataset.graphics='hd';r.dataset.motion='on';r.dataset.hdPageActive='true';}")
  for theme in ['night','mint','ocean','dusk','glass']:
   page.evaluate('t=>document.documentElement.dataset.theme=t',theme);page.locator('#openNewTask').hover();page.wait_for_timeout(300)
   res=page.evaluate("""()=>{let q=document.querySelector('#openNewTask'),s=getComputedStyle(q),nav=[...document.querySelectorAll('#desktopNav .workspace-tabs a.btn:not([aria-current]),#desktopNav summary')].filter(e=>e.getBoundingClientRect().width>0);return {duration:s.animationDuration,position:s.backgroundPosition,palette:s.getPropertyValue('--hd-neon'),nav:nav.map(e=>[getComputedStyle(e).borderColor,getComputedStyle(e).boxShadow]),strips:getComputedStyle(document.querySelector('body>header'),'::after').content}}""");page.wait_for_timeout(650);b=page.locator('#openNewTask').evaluate('e=>getComputedStyle(e).backgroundPosition');assert res['duration']=='12s' and res['position']!=b and res['strips']=='none',res;assert all(a[0]=='rgba(0, 0, 0, 0)' and a[1]=='none' for a in res['nav']),res;print('PASS HD',theme,res['palette'],flush=True)
  browser.close()
finally:
 proc.terminate();proc.wait(timeout=10)
