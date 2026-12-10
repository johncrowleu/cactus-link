"""Real view and photo compression in Chromium; mocked API, not a physical mobile device."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, io
from PIL import Image
root=Path(__file__).resolve().parents[1]
css=(root/'public/cactus-bundle.css').read_text()
view=(root/'public/views/transport.mjs').read_text()+'\nwindow.transportView=transportView;window.compressTransportPhoto=compressTransportPhoto;'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':375,'height':820});page.set_default_timeout(30000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<html data-theme="night"><head><style>'+css+'</style></head><body class="signed-in"><main class="container"><div class="page" id="testpage"></div></main></body></html>')
 page.add_script_tag(content=view,type='module');page.wait_for_function('typeof transportView==="function"')
 page.evaluate('''()=>{window.vehicle={employee_id:'driver',name:'Toyota Corolla',last_odometer:1000,oil_date:'2026-11-01',oil_odometer:900,oil_since:100,oil_due:true,oil_interval:100,display_name:'Водитель'};window.data={today:'2026-11-30',month:'2026-11',vehicle,open:null,rows:[],vehicles:[vehicle],canReport:true,canSettings:true};window.calls=[];window.ctx={user:{id:'driver'},esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),layout:s=>document.getElementById('testpage').innerHTML=s,alive:()=>true,refresh:async()=>transportView(ctx),run:(b,f)=>async e=>{e.preventDefault();try{await f();}catch(e){window.failure=e.message;throw e;}},upload:async(file,purpose)=>{if(file.size>1000000||purpose!=='transport')throw Error('photo limit');calls.push(['upload',file.size]);return {objectId:'obj_'+calls.length};},api:async(path,x)=>{calls.push([path,x]);if(path==='/transport/start'){data.open={id:'shift',start_km:x.km,day:data.today};return {ok:true};}if(path==='/transport/finish'){data.rows=[{...data.open,end_km:x.km,employee_id:'driver',ended_at:1,display_name:'Водитель',vehicle_name:'Toyota Corolla',start_photo:'obj_morning',end_photo:'obj_evening',car_photo:'obj_car'}];data.todayShift=data.rows[0];data.open=null;return {ok:true};}if(path==='/transport/settings')return {employees:[{id:'driver',name:'Водитель',fields:[{key:'km',name:'Рабочий пробег',unit:'км'}]}],vehicles:[{employee_id:'driver',name:'Toyota Corolla',fact_key:'km',oil_interval:100}]};return structuredClone(data);}};}''')
 page.evaluate('transportView(ctx)');page.get_by_role('heading',name='Транспорт',exact=True).wait_for()
 for width in [320,375,768,1024,1440]:
  page.set_viewport_size({'width':width,'height':820})
  for theme in ['night','mint','ocean','dusk','glass']:
   page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
   assert page.locator('.transport-page').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1'),(width,theme)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,theme)
  print('PASS transport geometry',width,flush=True)
 page.set_viewport_size({'width':375,'height':820})
 buf=io.BytesIO();Image.effect_noise((2200,1800),100).convert('RGB').save(buf,format='JPEG',quality=98);photo={'name':'test.jpg','mimeType':'image/jpeg','buffer':buf.getvalue()}
 page.locator('#trKm').fill('1012');page.locator('#trOdo').set_input_files(photo);page.locator('#trCar').set_input_files(photo);page.locator('#trSubmit').click();page.get_by_role('heading',name='Завершить смену').wait_for();page.locator('#trKm').fill('1112');page.locator('#trOdo').set_input_files(photo);page.locator('#trSubmit').click();page.get_by_text('Смена за сегодня завершена',exact=False).wait_for();page.screenshot(path='/tmp/cactus1217-transport-shift-375.png',full_page=True,animations='disabled');assert page.locator('.tr-day .tr-photos a').count()==3;assert '100 км' in page.locator('.tr-day').inner_text()
 page.locator('.tr-day .tr-photos a').first.click();assert page.locator('.tr-photo-dialog').is_visible();page.get_by_role('button',name='Закрыть',exact=True).click();page.locator('.tr-photo-dialog').wait_for(state='detached')
 page.locator('#trSettings summary').click();page.locator('#trEmployee').wait_for();page.locator('#trEmployee').select_option('driver');assert page.locator('#trFact').count()==0;assert 'автоматически' in page.locator('#trMotivationStatus').inner_text();assert page.locator('#trInterval').input_value()=='100';assert not errors,errors
 print('PASS start/finish, real JPEG compression, 3 photo links, modal, settings',flush=True)
 page.evaluate("""()=>{data={today:'2026-11-30',month:'2026-11',vehicle:null,open:null,rows:[],vehicles:[],canReport:false,canSettings:false,directory:[{employee_id:'driver',display_name:'Иван Петров',name:'Toyota',plate:'А 123 АА 125',department_id:'d1',department_name:'Склад 1',payload_kg:1500,volume_m3:12.4},{employee_id:'driver2',display_name:'Пётр Иванов',name:'Ford',plate:'В 456 ВВ 125',department_id:'d2',department_name:'Склад 2',payload_kg:2000,volume_m3:16}]};return transportView(ctx)}""")
 assert page.locator('#trDirectory').evaluate('(e)=>e.open')
 assert page.locator('.tr-directory-car:visible').count()==2
 assert page.locator('#trMonth').count()==0 and page.locator('#trSettings').count()==0
 page.locator('#trSearch').fill('123');assert page.locator('.tr-directory-car:visible').count()==1
 page.locator('#trSearch').fill('');page.locator('#trDepartmentFilter').select_option('d2');assert 'Ford' in page.locator('.tr-directory-car:visible').inner_text()
 for width in [320,375,768,1024,1440]:
  page.set_viewport_size({'width':width,'height':820})
  for theme in ['night','mint','ocean','dusk','glass']:
   page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,theme)
 assert not errors,errors
 page.set_viewport_size({'width':1440,'height':820});page.evaluate("document.documentElement.dataset.theme='night'");page.screenshot(path='/tmp/cactus1217-transport-directory-1440.png',full_page=True,animations='disabled')
 print('PASS public vehicle directory, search, department filter and responsive geometry',flush=True)
 # Fuel form with real compression, monthly report and scoped correction dialog.
 page.evaluate('''()=>{data={today:'2026-11-30',month:'2026-11',vehicle,open:null,todayShift:{ended_at:1,start_km:1000,end_km:1100},rows:[],vehicles:[],fuel:[],canReport:false,canSettings:false,directory:[]};let old=ctx.api;ctx.api=async(path,x)=>{if(path==='/transport/fuel'){calls.push([path,x]);data.fuel.push({id:'fuel1',employee_id:'driver',day:x.day,liters_ml:Math.round(x.liters*1000),amount_cents:Math.round(x.amount*100),photo:x.photo,changed_at:0,display_name:'Водитель',can_edit:0});return {ok:true};}if(path==='/transport/edit'||path==='/transport/fuel/edit'||path==='/transport/delegate'){calls.push([path,x]);return {ok:true};}return old(path,x);};return transportView(ctx)}''')
 page.set_viewport_size({'width':375,'height':820});page.locator('#trFuelLiters').fill('37.125');page.locator('#trFuelAmount').fill('2381.46');page.locator('#trFuelPhoto').set_input_files(photo);page.locator('#trFuelSave').click();page.locator('#trFuelRows article').wait_for();assert page.locator('#trFuelRows [data-tr-photo]').count()==1;assert page.locator('[data-tr-fuel-edit]').count()==0
 page.evaluate('''()=>{data.vehicle=null;data.canReport=true;data.canEdit=true;data.canAdd=true;data.vehicles=[{...vehicle,can_edit:1,can_add:1,can_report:1}];data.fuel[0].can_edit=1;data.fuel[0].can_report=1;data.rows=[{id:'shift1',employee_id:'driver',day:data.today,start_km:1012,end_km:1112,ended_at:1,changed_at:3,display_name:'Водитель',vehicle_name:'Toyota',can_edit:1,can_report:1}];return transportView(ctx)}''')
 assert page.locator('#trReportLiters').inner_text().replace(',','.')=='37.125 л';assert '2' in page.locator('#trReportFuel').inner_text()
 for width in [320,375,768,1024,1440]:
  page.set_viewport_size({'width':width,'height':820})
  for theme in ['night','mint','ocean','dusk','glass']:
   page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,theme)
 page.set_viewport_size({'width':1440,'height':820});page.evaluate("document.documentElement.dataset.theme='night'");page.screenshot(path='/tmp/cactus1217-transport-report-1440.png',full_page=True,animations='disabled');page.set_viewport_size({'width':375,'height':820});page.screenshot(path='/tmp/cactus1217-transport-report-375.png',full_page=True,animations='disabled');page.locator('[data-tr-edit]').click();page.locator('#trEditForm').wait_for();page.screenshot(path='/tmp/cactus1217-transport-edit-dialog-375.png',full_page=True,animations='disabled');page.locator('#trEditEnd').fill('1122');page.locator('#trEditReason').fill('Опечатка');page.locator('#trEditSave').click();page.locator('#trEditForm').wait_for(state='detached');assert page.evaluate("calls.some(([p,x])=>p==='/transport/edit'&&x.endKm===1122&&x.version===3)")
 page.locator('[data-tr-fuel-edit]').click();page.locator('#trEditLiters').fill('40');page.locator('#trEditReason').fill('Чек');page.locator('#trEditSave').click();page.locator('#trEditForm').wait_for(state='detached');assert page.evaluate("calls.some(([p,x])=>p==='/transport/fuel/edit'&&x.liters===40)")
 page.locator('#trDriver').select_option('driver');page.locator('#trDelegate').click();assert page.locator('#trEditDriver').input_value()=='driver';page.locator('#trEditStart').fill('900');page.locator('#trEditEnd').fill('1000');page.locator('#trEditReason').fill('Внесено за водителя')
 for field in ['#trEditMorning','#trEditCar','#trEditEvening']:page.locator(field).set_input_files(photo)
 page.locator('#trEditSave').click();page.locator('#trEditForm').wait_for(state='detached');assert page.evaluate("calls.some(([p,x])=>p==='/transport/delegate'&&x.employeeId==='driver'&&x.endKm===1000&&x.endPhoto)")
 assert not errors,errors
 print('PASS fuel form, JPEG receipt, monthly totals, shift/fuel corrections, delegated entry, five widths and themes',flush=True);b.close()
