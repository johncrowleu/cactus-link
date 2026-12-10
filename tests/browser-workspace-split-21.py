"""Use actual browser modules and CSS; synthetic APIs, no live Cloudflare access."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
import json,mimetypes,os
ROOT=Path(__file__).resolve().parents[1]/'public'
ORIGIN='http://127.0.0.1:8799'
SID='11111111-1111-4111-8111-111111111111'
RID='22222222-2222-4222-8222-222222222222'
USER={'id':'worker','name':'Иванов Иван Иванович','role':'employee','theme':'night','canChat':True,'canDirectory':True}
PROFILE={'id':'worker','name':USER['name'],'surname':'Иванов','first_name':'Иван','patronymic':'Иванович','username':'login13','department':'Склад','position_title':'Сотрудник'}

def handle(route):
 req=route.request; u=urlsplit(req.url);p=u.path
 if p.startswith('/api/'):
  path=p[4:];d={}
  if path=='/bootstrap':d={'user':USER,'profile':PROFILE,'notifications':{'items':[],'unread':0,'chatUnread':0},'onboarding':{'version':1,'status':'completed'},'quizzes':{'assigned':[]}}
  elif path=='/me':d={'user':USER}
  elif path=='/profile':d=PROFILE
  elif path=='/chat':d=[{'id':'a','name':'Анна Иванова','unread':0}]
  elif path=='/chat/groups':d=[]
  elif path=='/chat/thread':d={'messages':[{'id':'m1','seq':1,'sender':'a','recipient':'worker','body':'Проверка чата','sent_at':'2026-12-01T04:00:00Z'}],'before':None,'after':None,'pin':None}
  elif path=='/chat/drafts':d={'drafts':[]}
  elif path=='/sections/'+SID:d={'id':SID,'revision_id':RID,'slot':'first','version':8,'number':1,'group_name':'Основной склад','crew':1,'stage':'count','canWrite':True,'waiting':False,'addressEnabled':True,'items':[{'id':'item1','name':'Коробка','variant':'S','address':'А-01'},{'id':'item2','name':'Товар','variant':'L','address':'Б-02'}],'draft':None,'draftToken':None,'saved':None}
  elif path=='/sections/'+SID+'/draft':d={'ok':True,'draftToken':'t1','draft':None}
  elif path=='/notifications/badges':d={'unread':0,'chatUnread':0}
  elif path=='/push/feed':d={'events':[],'cursor':0}
  route.fulfill(status=200,content_type='application/json',body=json.dumps(d));return
 f=ROOT/('index.html' if p=='/' else p.lstrip('/'))
 if not f.is_file():route.fulfill(status=404,body='');return
 ct='text/javascript' if f.suffix=='.mjs' else mimetypes.guess_type(str(f))[0] or 'application/octet-stream'
 headers={}
 if p=='/':
  allowed='workspacePane=1' in u.query and req.headers.get('sec-fetch-dest')=='iframe' and req.headers.get('sec-fetch-site')=='same-origin'
  headers={'x-frame-options':'SAMEORIGIN' if allowed else 'DENY','content-security-policy':"frame-ancestors 'self'" if allowed else "frame-ancestors 'none'"}
 route.fulfill(status=200,content_type=ct,headers=headers,body=f.read_bytes())

with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 ctx=browser.new_context(viewport={'width':1500,'height':900},service_workers='block',reduced_motion='reduce')
 ctx.route(ORIGIN+'/**',handle)
 ctx.add_init_script('''() => {}''') if False else None
 state={'tabs':[{'id':'primary','route':'#s/'+SID},{'id':'chat','route':'#messages/a'},{'id':'profile','route':'#profile'}],'active':'primary','split':None}
 ctx.add_init_script("""if(top===self&&!localStorage.getItem('cactus-workspace-tabs:worker'))localStorage.setItem('cactus-workspace-tabs:worker',"""+json.dumps(json.dumps(state))+"""); window.WebSocket=class{constructor(){this.readyState=0;}close(){this.readyState=3;}};window.confirm=()=>true;""")
 page=ctx.new_page();page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(ORIGIN+'/#s/'+SID,wait_until='domcontentloaded');page.locator('[data-count]').first.wait_for();print('primary revision rendered',flush=True)
 tab=page.locator('[data-workspace-drag=chat]');tab.wait_for();tab.drag_to(page.locator('#root'),target_position={'x':700,'y':180});
 frame=page.frame_locator('.workspace-split-pane iframe');frame.locator('#compose textarea').wait_for();print('split messenger rendered',flush=True)
 assert page.locator('[data-count]').count()>=2
 assert page.locator('.workspace-split-pane').is_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 frame.locator('#compose textarea').fill('Сообщение во втором окне');page.locator('[data-count]').first.fill('3');assert frame.locator('#compose textarea').input_value()=='Сообщение во втором окне'
 # Width and tab route persist; the embedded document remains in place on primary tab changes.
 page.locator('.workspace-split-size input').fill('57');page.locator('[data-workspace-activate=profile]').click();page.locator('.profile-title').wait_for();assert frame.locator('#compose textarea').input_value()=='Сообщение во втором окне'
 assert page.locator('.profile-image').inner_text()=='И';assert page.evaluate('JSON.parse(localStorage.getItem("cactus-workspace-tabs:worker")).split.ratio')==57
 page.reload(wait_until='domcontentloaded');page.locator('.profile-title').wait_for();frame=page.frame_locator('.workspace-split-pane iframe');frame.locator('#compose textarea').wait_for();assert page.locator('.workspace-split-size input').input_value()=='57'
 page.locator('.workspace-split-head button').click();page.locator('.workspace-split-pane').wait_for(state='detached');assert page.locator('[data-workspace-activate=chat]').count()==1
 assert not errors,errors
 print('PASS drag-to-split, revision + chat, independent input, primary navigation, width and reload, close',flush=True)
 ctx.close();browser.close()
