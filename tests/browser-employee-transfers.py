"""Department-grouped transfer UI: request, accept, decline and mobile layout."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-ux-polish.py')}
exec((here/'browser-ux-polish.py').read_text().split('with sync_playwright() as p:')[0],ns)
patch=r'''()=>{
 depts.push({id:'old',name:'Старый отдел',active:1},{id:'new',name:'Новый отдел',active:1});
 employees.push({id:'worker',name:'Переводимый Сотрудник',role_key:'employee',active:1,department_id:'old',warehouse:'',position_title:'',has_password:true});
 window.transfers=[];const original=window.fetch;let sequence=0;
 window.fetch=async(path,opts)=>{
  const p=String(path).replace(/^\/api/,'').split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;
  if(p==='/directory'){
   const response=await original(path,opts),data=await response.json();data.canTransfer=true;data.transfers=transfers;
   return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
  }
  if(p==='/admin/employees/worker/move'){
   const target=depts.find(d=>d.id===v.departmentId),source=depts.find(d=>d.id===employees.find(e=>e.id==='worker').department_id),id='transfer_'+(++sequence);
   transfers.push({id,employee_id:'worker',employee_name:'Переводимый Сотрудник',from_department_id:source?.id||null,to_department_id:target.id,from_department:source?.name||'Без отдела',to_department:target.name,effective_day:v.effectiveDay,direction:'outgoing',status:'pending',canDecide:true});
   return new Response(JSON.stringify({ok:true,id,status:'pending'}),{status:200,headers:{'Content-Type':'application/json'}});
  }
  const decision=p.match(/^\/directory\/transfers\/(transfer_\d+)$/);
  if(decision){
   const transfer=transfers.find(t=>t.id===decision[1]);transfer.status=v.decision==='accept'?'completed':'declined';transfer.canDecide=false;
   if(v.decision==='accept')employees.find(e=>e.id==='worker').department_id=transfer.to_department_id;
   return new Response(JSON.stringify({ok:true,status:transfer.status}),{status:200,headers:{'Content-Type':'application/json'}});
  }
  return original(path,opts);
 };
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in (375,1440):
  page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(ns['html']);page.evaluate(ns['mock'],{});page.evaluate(patch);page.add_script_tag(content=ns['app'],type='module')
  card=page.locator('[data-employee-id=worker]');card.wait_for();assert card.locator('.employee-kebab-menu').is_hidden();card.locator('.employee-kebab summary').click();assert card.locator('.employee-kebab-menu').is_visible()
  form=card.locator('[data-transfer-form=worker]');form.locator('[name=departmentId]').select_option('new');form.locator('[name=effectiveDay]').fill('2026-12-10')
  assert card.locator('[data-terminate-form=worker] [name=effectiveDay]').get_attribute('max')==card.locator('[data-terminate-form=worker] [name=effectiveDay]').input_value()
  form.locator('button[type=submit]').click();request=page.locator('[data-transfer-request=transfer_1]');request.wait_for()
  assert request.locator('[data-transfer-decision=accept]').inner_text()=='Принять'
  assert page.locator('[data-department-group=old] [data-employee-id=worker]').count()==1
  request.locator('[data-transfer-decision=accept]').click();page.wait_for_function("document.querySelector('[data-department-group=new] [data-employee-id=worker]')")
  assert page.locator('[data-department-group=old] [data-employee-id=worker]').count()==0
  card=page.locator('[data-employee-id=worker]');card.locator('.employee-kebab summary').click();form=card.locator('[data-transfer-form=worker]');form.locator('[name=departmentId]').select_option('old');form.locator('button[type=submit]').click()
  request=page.locator('[data-transfer-request=transfer_2]');request.wait_for();request.locator('[data-transfer-decision=decline]').click();page.wait_for_function("!document.querySelector('[data-transfer-request=transfer_2]')")
  assert page.locator('[data-department-group=new] [data-employee-id=worker]').count()==1
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
  if os.environ.get('CACTUS_SCREENSHOTS'):page.screenshot(path=f'{os.environ["CACTUS_SCREENSHOTS"]}/transfer-{width}.png',full_page=True)
  assert not errors,errors;page.close();print('PASS transfer UI: grouped request, accept, decline, termination date limit',width,flush=True)
 browser.close()
