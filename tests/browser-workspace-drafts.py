"""Workspace tabs and server-backed chat drafts on isolated devices (375/1440)."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,json
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-ux-polish.py')}
exec((here/'browser-ux-polish.py').read_text().split('with sync_playwright() as p:')[0],ns)
mock=r'''({route})=>{
 const saved=()=>{try{return JSON.parse(window.name||'{}')}catch{return {}}},persist=data=>window.name=JSON.stringify(data);
 if(!window.name)persist({});Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>saved()[k]??null,setItem:(k,v)=>{const d=saved();d[k]=String(v);persist(d)},removeItem:k=>{const d=saved();delete d[k];persist(d)}}});
 Object.defineProperty(window,'isSecureContext',{configurable:true,value:true});if(typeof crypto.randomUUID!=='function')Object.defineProperty(crypto,'randomUUID',{configurable:true,value:()=>'00000000-0000-4000-8000-'+String(Date.now()).padStart(12,'0')});Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{addEventListener(){},removeEventListener(){},register:async()=>({})}});
 window.WebSocket=class{constructor(){this.readyState=0}close(){this.readyState=3}};
 const user={id:'owner',name:'Владелец',role:'admin',owner:true,rootOwner:true,canDirectory:true,canTasks:true,canChat:true,canDocs:true,canQuiz:true,canAnalytics:true,canEvents:true,theme:'mint',policy:{scopes:{},switches:{}}};
 window.notice=window.notice||{key:'message:1',title:'Новое сообщение',destination:'messages/peer',timestamp:'2026-12-02T03:00:00Z',label:'Сообщение',category:'messages',archived:0,read_at:null};
 const notices=()=>({items:[notice],next:null,unread:notice.read_at?0:1,categories:{messages:{total:1,unread:notice.read_at?0:1}}});
 const people=[{id:'peer',name:'Сотрудник',active:1,last_read_seq:0}],groups=[],cat={projects:[],flows:[],templates:[],create:{project:true,flow:true,template:true}};
 window.fetch=async(path,opts)=>{
  const u=new URL(path,'https://fake.invalid'),p=u.pathname.replace(/^\/api/,''),v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={},status=200;
  if(p==='/bootstrap')d={user,notifications:notices(),profile:{name:user.name},onboarding:{version:1,status:'completed'},quizzes:{assigned:[]}};
  else if(p==='/me')d={user};else if(p==='/notifications/badges')d={unread:notices().unread,chatUnread:0};
  else if(p==='/notifications')d=notices();else if(p==='/notifications/read'){notice.read_at='2026-12-02T03:01:00Z';d={ok:true}}
  else if(p==='/chat/drafts'){
   const offline=localStorage.getItem('test-offline')==='1';if(offline)status=503;
   else d=await window.draftBackend(v||null);
  }else if(p==='/chat'&&v){d=await window.draftBackend({send:v});}
  else if(p==='/chat')d=people;else if(p==='/chat/groups')d=groups;
  else if(p==='/chat/thread'){const state=await window.draftBackend({messages:true});d={messages:state.messages,before:null,after:null,pin:null};}
  else if(p==='/chat/presence')d={online:false,lastSeen:null};else if(p==='/chat/read')d={ok:true};
  else if(p==='/tasks/catalogue')d=cat;else if(p==='/tasks')d={tasks:[],staff:[{id:'owner',name:'Владелец'}],canCreate:true};
  else if(p==='/revisions')d=[];else if(p==='/push/feed')d={events:[],cursor:0};else if(p==='/push/status')d={available:false,devices:[]};
  return new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
 };location.hash=route;
}'''
server={'drafts':{},'revision':0,'messages':[]}
def backend(arg):
 if arg is None:return {'drafts':[dict(destinationKey=k,content=v['content'],updatedAt=v['updatedAt'],revision=v['revision']) for k,v in server['drafts'].items()]}
 if 'send' in arg:
  body=arg['send'];server['messages'].append({'id':'message-1','seq':1,'sender':'owner','recipient':'peer','body':body['message'],'sent_at':'2026-12-02T03:02:00Z','reactions':[]});return {'id':'message-1','seq':1}
 if arg.get('messages'):return {'messages':server['messages']}
 key=arg['destinationKey'];content=arg['content']
 if not content:server['drafts'].pop(key,None);return {'ok':True,'destinationKey':key,'content':'','updatedAt':server['revision']+1}
 server['revision']+=1;old=server['drafts'].get(key,{});row={'content':content,'updatedAt':server['revision'],'revision':old.get('revision',0)+1};server['drafts'][key]=row
 return {'ok':True,'destinationKey':key,'content':content,**row}
def boot(page,route):
 page.set_content(ns['html']);page.evaluate(mock,{'route':route});page.add_script_tag(content=ns['app'],type='module')
def tab_route(page):return page.locator('.workspace-browser-tab.active [data-workspace-activate]').get_attribute('title')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in (375,1440):
  server['drafts'].clear();server['messages'].clear();server['revision']=0
  context_a=browser.new_context(viewport={'width':width,'height':900},reduced_motion='reduce');a=context_a.new_page();a.set_default_timeout(10000);a.expose_function('draftBackend',backend);errors_a=[];a.on('pageerror',lambda e:errors_a.append(str(e)))
  boot(a,'messages/peer');a.locator('#compose textarea').wait_for();a.locator('#compose textarea').fill('Черновик с компьютера');a.wait_for_timeout(650);assert 'p:peer' in server['drafts']
  context_b=browser.new_context(viewport={'width':width,'height':900},reduced_motion='reduce');b=context_b.new_page();b.set_default_timeout(10000);b.expose_function('draftBackend',backend);errors_b=[];b.on('pageerror',lambda e:errors_b.append(str(e)))
  boot(b,'messages/peer');b.locator('#compose textarea').wait_for();b.wait_for_function("document.querySelector('#compose textarea').value==='Черновик с компьютера'")
  b.locator('#compose textarea').fill('Обновлено с телефона');b.wait_for_timeout(650)
  boot(a,'messages/peer');a.locator('#compose textarea').wait_for();a.wait_for_function("document.querySelector('#compose textarea').value==='Обновлено с телефона'")
  a.locator('#compose textarea').fill('Офлайн черновик');a.evaluate("localStorage.setItem('test-offline','1')");a.wait_for_timeout(650);boot(a,'messages/peer');a.locator('#compose textarea').wait_for();a.wait_for_function("document.querySelector('#compose textarea').value==='Офлайн черновик'")
  b.locator('#compose textarea').fill('Отправленное сообщение');b.wait_for_timeout(650);b.locator('#compose [type=submit]').click();b.wait_for_timeout(1200);assert b.locator('#compose textarea').input_value()=='',(b.locator('#chatSendStatus').inner_text(),errors_b,server);assert 'p:peer' not in server['drafts'];assert len(server['messages'])==1
  # Ctrl-click opens independent task and revision tabs without losing chat.
  b.evaluate(r"""()=>{for(const [route,text] of [['#tasks','Задачи'],['#revisions/catalog','Ревизии']]){const a=document.createElement('a');a.href=route;a.textContent=text;a.id='test-'+route.slice(1).replace(/\W/g,'-');document.body.append(a)}}""")
  b.locator('#test-tasks').dispatch_event('click',{'ctrlKey':True});b.locator('.task-list-v9').wait_for();assert tab_route(b)=='#tasks'
  b.locator('#test-revisions-catalog').dispatch_event('click',{'ctrlKey':True});b.get_by_role('heading',name='Все ревизии').wait_for();assert tab_route(b)=='#revisions/catalog';assert b.locator('.workspace-browser-tab').count()==3
  boot(b,'revisions/catalog');b.get_by_role('heading',name='Все ревизии').wait_for();assert b.locator('.workspace-browser-tab').count()==3;assert tab_route(b)=='#revisions/catalog'
  chat_tab=b.locator('[data-workspace-activate][title="#messages/peer"]');chat_tab.click();b.locator('#compose textarea').wait_for();b.locator('[data-workspace-close]').last.click();b.wait_for_function("document.querySelectorAll('.workspace-browser-tab').length===2");assert b.locator('.workspace-browser-tab').count()==2
  assert b.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors_a,errors_a;assert not errors_b,errors_b
  # A notification opens its exact conversation in a tab and remains in history.
  c=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce');c.set_default_timeout(10000);c.expose_function('draftBackend',backend);errors_c=[];c.on('pageerror',lambda e:errors_c.append(str(e)));boot(c,'notifications');c.locator('#noticeRows').wait_for();c.locator('#bellToggle').click();c.locator('#topPopover [data-notify]').click();c.locator('#compose textarea').wait_for();assert tab_route(c)=='#messages/peer';assert c.locator('.workspace-browser-tab').count()==2
  c.locator('[data-workspace-activate][title="#notifications"]').click();c.locator('#noticeRows').get_by_text('Новое сообщение',exact=True).wait_for();assert c.locator('#noticeUnread').inner_text()=='0';assert not errors_c,errors_c
  print(f'PASS workspace/drafts: two devices, reload, offline, send clear, tabs and notification {width}')
  context_a.close();context_b.close();c.context.close()
 browser.close()
