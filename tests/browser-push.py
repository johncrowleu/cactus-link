"""Push settings UI: permission, subscription, retry, recovery and revocation in Chromium."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import re,base64,posixpath,os
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>')
html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+(root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html)
html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
app=code('app.mjs')
mock=r'''()=>{
 Object.defineProperty(window,'isSecureContext',{configurable:true,value:true});
 const store=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});
 const user={id:'me',name:'Сотрудник',role:'admin',owner:true,rootOwner:true,theme:'night',canTasks:true,canEvents:true,canChat:true,policy:{scopes:{},switches:{}}};
 window.pushMode='ok';window.permissionResult='granted';window.posts=[];window.subscribeCount=0;window.unsubscribeCount=0;window.deviceRegistered=false;window.expiredReturned=false;
 window.Notification=function(){};Object.defineProperty(Notification,'permission',{configurable:true,get:()=>window.permissionResult});Notification.requestPermission=async()=>window.permissionResult;window.PushManager=function(){};
 const key=Uint8Array.from([4,...Array(64).fill(7)]),encoded=btoa(String.fromCharCode(...key)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
 let current=null;const makeSub=options=>({endpoint:'https://fcm.googleapis.com/fcm/send/browser-test',options,toJSON:()=>({keys:{p256dh:encoded,auth:'AAAAAAAAAAAAAAAAAAAAAA'}}),unsubscribe:async()=>{unsubscribeCount++;current=null;return true;}});
 const registration={pushManager:{getSubscription:async()=>current,subscribe:async options=>{if(pushMode==='denied-subscription')throw new DOMException('denied','NotAllowedError');if(pushMode==='subscribe-offline')throw Error('offline');subscribeCount++;current=makeSub(options);return current;}}};
 Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:async()=>registration,ready:Promise.resolve(registration),getRegistration:async()=>registration,addEventListener:()=>{}}});
 window.fetch=async(path,opts={})=>{const u=new URL(path,'https://fake.invalid'),p=u.pathname.replace(/^\/api/,'');let data={},status=200;
  if(p==='/me')data={user};
  else if(p==='/bootstrap')data={user,profile:{name:user.name},onboarding:{version:1,status:'completed'},notifications:{items:[],unread:0,categories:{}},quizzes:{assigned:[]}};
  else if(p==='/push/config')data={available:true,publicKey:encoded};
  else if(p==='/push/status')data={available:true,devices:deviceRegistered?[{delivery_status:pushMode==='server-network'?'network_error':'201'}]:[]};
  else if(p==='/push/feed')data={cursor:0,events:[]};
  else if(p==='/notifications/badges')data={unread:0,chatUnread:0};
  else if(p==='/push/device'){const input=JSON.parse(opts.body);posts.push({path:p,input});deviceRegistered=input.remove!==true;data={ok:true};}
  else if(p==='/push/preferences'){posts.push({path:p,input:JSON.parse(opts.body)});data={ok:true};}
  else if(p==='/push/test'){
   posts.push({path:p,input:JSON.parse(opts.body)});
   if(pushMode==='expired'&&!expiredReturned){expiredReturned=true;deviceRegistered=false;status=410;data={error:'Подписка устарела. Линк перерегистрирует устройство и повторит проверку.'};}
   else if(pushMode==='server-network'){status=502;data={error:'Серверу не удалось связаться с push-сервисом. Линк уже повторил попытку; обычные уведомления будут отправляться автоматически.'};}
   else data={ok:true,status:201};
  }
  return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 };
 location.hash='settings';
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in (375,1440):
  page=browser.new_page(viewport={'width':width,'height':900});page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate("document.documentElement.removeAttribute('data-link-boot')");page.evaluate(mock);page.add_script_tag(content=app,type='module');page.locator('#pushOn').wait_for()
  page.locator('#pushOn').click();page.get_by_text('Push включены для этого устройства.',exact=True).wait_for();assert page.evaluate('subscribeCount')==1
  page.locator('#pushOn').click();page.wait_for_function('document.querySelector("#pushStatus").textContent.includes("Push включены")');assert page.evaluate('subscribeCount')==1
  page.locator('#pushSave').click();page.get_by_text('Настройки push применены.',exact=True).wait_for();assert page.evaluate('posts.some(x=>x.path==="/push/preferences")')
  page.locator('#pushTest').click();page.get_by_text('Push-сервис принял тест: HTTP 201.',exact=False).wait_for()
  page.locator('#pushOff').click();page.get_by_text('Push отключены.',exact=True).wait_for();assert page.evaluate('unsubscribeCount')==1;assert page.evaluate('localStorage.getItem("cactus-push-enabled:me")')=='off'
  page.evaluate('permissionResult="denied"');page.locator('#pushOn').click();page.get_by_text('Уведомления заблокированы.',exact=False).wait_for()
  page.evaluate('permissionResult="granted";pushMode="subscribe-offline"');page.locator('#pushOn').click();page.get_by_text('Браузер не смог создать push-подписку.',exact=False).wait_for()
  page.evaluate('pushMode="expired";expiredReturned=false');before=page.evaluate('subscribeCount');page.locator('#pushTest').click();page.get_by_text('Push-сервис принял тест: HTTP 201.',exact=False).wait_for();assert page.evaluate('subscribeCount')==before+2;assert page.evaluate('unsubscribeCount')==2
  page.evaluate('pushMode="server-network"');page.locator('#pushTest').click();page.get_by_text('Серверу не удалось связаться с push-сервисом.',exact=False).wait_for();assert 'network_error' not in page.locator('#error').inner_text()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width;assert not errors,errors;print('PASS',width)
  page.close()
 browser.close()
