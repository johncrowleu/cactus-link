"""Browser verification of the register selector with a synthetic API (server tested separately)."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':1000});page.set_default_timeout(10000);page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'})
 page.evaluate('''()=>{let old=window.fetch,v={id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',employee_id:'other',starts:'2027-03-10',ends:'2027-03-16',status:'requested',can_change_status:1,can_decide:1};window.fetch=async(path,opt)=>{const u=new URL(path,'https://fake.invalid');let d;if(u.pathname==='/api/hr/vacation-register'){let used=v.status==='approved'?7:0;d={year:2027,rows:[{id:'other',name:'Тестовый сотрудник',department:'Склад',active:1,entitled:36,used,remaining:36-used,periods:[v]}],history:[],canApprove:true,canPlan:true,canEdit:true,availableYears:[2027]}}else if(u.pathname==='/api/documents'){d={templates:[]}}else if(u.pathname==='/api/hr/vacations/'+v.id){let body=JSON.parse(opt.body);if(body.expectedStatus!==v.status)throw Error('Stale');v.status=body.status;d={ok:true}}else return old(path,opt);return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})}}''')
 page.add_script_tag(content=ns['app'],type='module');page.locator('#smartHome').wait_for();page.evaluate("location.hash='vacation-register?year=2027&view=year'");page.locator('#vacationAnnual [data-vacation]').first.click();page.locator('#vacStatusChange').wait_for(state='attached')
 assert page.locator('#vacStatusChange option').count()==4
 # Real custom select, not browser-native menu.
 trigger=page.locator('.vac-status-editor .cl-select-trigger');trigger.click();page.get_by_role('option',name='Согласован',exact=True).click();page.locator('#vacStatusApply').click();page.wait_for_function("document.querySelector('.vacation-detail .vacation-status')?.textContent==='Согласован'");assert page.locator('#vacationAnnual .vac-year-chip.approved').count()==1
 page.evaluate("location.hash='vacation-register?year=2027&view=days'");page.locator('#vacationGrid [data-vacation]').first.click();page.locator('#vacStatusChange').wait_for(state='attached');page.locator('.vac-status-editor .cl-select-trigger').click();page.get_by_role('option',name='Отменён',exact=True).click();page.locator('#vacStatusApply').click();page.wait_for_function("document.querySelector('.vacation-detail .vacation-status')?.textContent==='Отменён'");assert page.locator('#vacationGrid .vac-cell.cancelled').count()==7
 print('PASS annual/daily, custom dropdown, apply, updated cells',flush=True);browser.close()
