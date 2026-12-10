"""Exercise the real Control view and stale-subscription client logic in Chromium.
Server responses and PushManager are simulated; no actual mobile APNs/FCM delivery.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
css=(root/'public/cactus-bundle.css').read_text()
view=(root/'public/views/control.mjs').read_text()+'\nwindow.controlView=controlView;'
app=(root/'public/app.mjs').read_text()
save=app[app.index('async function savePushSubscription('):app.index('async function enablePush(')]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':1440,'height':920});page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<html data-theme="night"><head><style>'+css+'</style></head><body class="signed-in"><main class="container"><div class="page" id="testpage"></div></main></body></html>')
 page.add_script_tag(content=view,type='module');page.wait_for_function('typeof controlView==="function"')
 page.evaluate('''()=>{const now=Date.now(),check=(key,status='ok')=>({key,status}),jobs=['push','recurrences','deadlines','vacations','integrations','announcements','auth','storage'];window.data={release:'26.11.71',schema:'50',checkedAt:now,checks:[check('schema'),check('accounts'),check('credentials'),check('storageBinding','configured')],modules:['database','authorization','passkeys','payroll','timesheet','revisions','tasks','messenger','notifications','documents'].map(k=>check(k)),background:jobs.map(key=>({key,status:key==='push'?'warning':'ok',at:now,report:key==='push'?{accepted:2,expired:1,failed:1}:null})),errors:[{family:'notifications',kind:'sql-limit',stage:'dispatch',route:'/api/notifications/badges',requestId:'abc-123',at:now}],push:{configuration:{status:'configured'},delivery:{devices:4,accepted:2,errors:1,expired:1,deferred:0,lastAccepted:now}},storage:{objects:33,bytes:18400000},backup:{lastAttempt:now,stale:false,lastResult:'success'},autoHealth:{at:now,status:'ok',warnings:[]},autoRepair:{at:now,status:'ok',auth:{sessions:2},push:{devices:0,queue:3}},repair:null};window.calls=[];window.ctx={user:{rootOwner:true},viewNo:1,esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),pageTitle:s=>'<h1>'+s+'</h1>',layout:s=>document.getElementById('testpage').innerHTML=s,$:id=>document.getElementById(id),run:(b,f)=>async e=>{e?.preventDefault();await f()},api:async (path,body)=>{calls.push([path,body]);if(path.endsWith('/repair')){data.repair={at:Date.now(),status:'ok',auth:{sessions:1},push:{devices:0,queue:2}};return data.repair;}return structuredClone(data)}};window.confirm=()=>true;}''')
 page.evaluate('controlView(ctx,ctx.viewNo)');page.get_by_role('heading',name='CACTUS CONTROL').wait_for();page.get_by_text('/api/notifications/badges',exact=True).wait_for()
 assert page.locator('#controlRefresh').is_visible();assert page.get_by_text('Ключи VAPID',exact=True).is_visible()
 for width in [320,375,768,1024,1440]:
  page.set_viewport_size({'width':width,'height':900})
  for theme in ['night','mint','ocean','dusk','glass']:
   page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
   assert page.locator('.control-dashboard').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1'),(width,theme)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,theme)
  print('PASS Control geometry',width,flush=True)
 page.locator('#controlRepair').click();page.wait_for_function('calls.some(x=>x[0]==="/admin/control/repair")');page.get_by_text('Просроченные сессии: 1',exact=False).wait_for()
 page.locator('#controlRefresh').click();page.wait_for_function('calls.filter(x=>x[0]==="/admin/control").length>=3')
 page.evaluate('ctx.user.rootOwner=false;controlView(ctx,++ctx.viewNo)');page.get_by_role('heading',name='Доступ ограничен').wait_for();assert page.evaluate('calls.filter(x=>x[0]==="/admin/control").length===3')
 page.add_script_tag(content='''let applePushReady=null;let sessionGen=1;const assertSession=g=>{if(g!==sessionGen)throw Error('stale session')};const pushPrefs=()=>({mask:7,vibrate:true});let attempts=0,unsub=0,sub=0;const api=async(path,data)=>{attempts++;if(attempts===1)throw Object.assign(Error('expired'),{status:410});};const old={endpoint:'https://web.push.apple.com/Q/old',toJSON:()=>({keys:{p256dh:'old',auth:'old'}}),unsubscribe:async()=>{unsub++;return true;}};const replacement={endpoint:'https://web.push.apple.com/Q/new',toJSON:()=>({keys:{p256dh:'new',auth:'new'}})};const reg={pushManager:{subscribe:async()=>{sub++;return replacement;}}};'''+save+'''\nwindow.runRecovery=async()=>{const result=await savePushSubscription(old,reg,new Uint8Array(65),1);return {endpoint:result.endpoint,attempts,unsub,sub}};''',type='module')
 page.wait_for_function('typeof runRecovery==="function"');result=page.evaluate('runRecovery()');assert result=={'endpoint':'https://web.push.apple.com/Q/new','attempts':2,'unsub':1,'sub':1},result
 assert not errors,errors;print('PASS real Control view, refresh, safe repair, owner guard, client renewal',flush=True)
 b.close()
