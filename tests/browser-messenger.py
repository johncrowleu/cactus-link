"""Offline browser smoke tests with synthetic API responses, not a live Cloudflare test.
Run: python -m pip install playwright; python -m playwright install chromium;
python tests/browser-smoke.py. CACTUS_CHROMIUM may point to an installed Chromium.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,mimetypes,re,base64,posixpath,os
from urllib.parse import urlsplit
root=Path(__file__).resolve().parents[1]/'public'
people=[{'id':'a','name':'Анна Иванова'},{'id':'b','name':'Борис Петров'},{'id':'c','name':'Светлана Орлова'},{'id':'owner','name':'Владелец'}]
pid='project_11111111-1111-4111-8111-111111111111';tid='task_22222222-2222-4222-8222-222222222222'
cat={'projects':[{'id':pid,'title':'Склад','description':'','stages':[],'members':['a'],'canEdit':True,'canMembers':True,'canArchive':True}],'flows':[],'templates':[],'create':{'project':True,'flow':True,'template':True}}
user={'id':'owner','name':'Владелец','role':'admin','owner':True,'rootOwner':True,'canChat':True,'canTasks':True,'canQuiz':True,'canDirectory':True,'canDocs':True,'canEvents':True,'theme':'glass'}
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
# Simulated long server history and lost response. This exercises the actual app modules and CSS.
group_id='group_11111111-1111-4111-8111-111111111111'
mock=r'''({user,people,group_id})=>{
if(!crypto.randomUUID){let seq=0;Object.defineProperty(crypto,'randomUUID',{value:()=>('00000000-0000-4000-8000-'+String(++seq).padStart(12,'0'))});}
window.posts=[];window.uploads=0;window.rejected=true;window.lastRead=0;window.roomOnline=true;
window.direct=Array.from({length:90},(_,i)=>({id:'m'+(i+1),seq:i+1,sender:'a',recipient:'owner',body:'Сообщение '+(i+1),sent_at:'2026-11-22T03:00:00Z',read_at:null}));
window.group=Array.from({length:90},(_,i)=>({id:'g'+(i+1),seq:i+1,sender_id:'a',content:'Группа '+(i+1),sent:'2026-11-22T03:00:00Z'}));
window.direct[87].reactions=[{emoji:'😂',count:1,mine:false}];window.direct[89].sent_at='2026-11-23T03:00:00Z';window.direct[89].reply='Сообщение 1';window.direct[89].reply_seq=1;
window.direct[88].file_name='voice.mp3';window.direct[88].file_mime='audio/mpeg';window.direct[88].sender='owner';window.direct[88].recipient='a';
window.fetch=async (input,opts)=>{const url=new URL(String(input),'https://cactus.example/');const path=url.pathname.replace(/^\/api/,'');let d={},code=200;
 const v=opts?.method==='POST'&&typeof opts.body==='string'?JSON.parse(opts.body):null;
 if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{}};
 else if(path==='/chat'&&!v)d=[{...people[0],unread:Math.max(0,90-lastRead),last_at:'2026-11-22T03:00:00Z',last_text:'Сообщение 90',last_sender:'a',last_seq:90},people[1]];
 else if(path==='/chat/groups')d=[{id:group_id,title:'Склад',owner_id:'owner',unread:90,last_at:'2026-11-22T01:00:00Z',last_text:'Группа 90',last_sender:'a',last_seq:90}];
 else if(path==='/chat/thread'||path==='/chat/groups/'+group_id){if(!roomOnline)throw Error('offline');const isGroup=path.includes('/groups/'),rows=isGroup?group:direct;const before=url.searchParams.has('before')?Number(url.searchParams.get('before')):Infinity,after=url.searchParams.has('after')?Number(url.searchParams.get('after')):null;
 const eligible=rows.filter(x=>x.seq<before&&(after===null||x.seq>after));const messages=after===null?eligible.slice(-40):eligible.slice(0,40);d={messages,before:after===null&&eligible.length>40?messages[0].seq:null,after:after!==null&&eligible.length>40?messages.at(-1).seq:null,pin:isGroup?null:{id:'m1',seq:1,text:'Сообщение 1'},group:{id:group_id,owner_id:'owner',last_read_seq:0},members:[{id:'a',name:'Анна Иванова',last_read_seq:0},{id:'owner',name:'Владелец',last_read_seq:0}]};}
 else if(path==='/chat/action'&&v?.action==='reaction'){const row=(v.group?group:direct).find(m=>m.id===v.id);row.reactions=v.emoji?[{emoji:v.emoji,count:1,mine:true}]:[];d={ok:true};}
 else if(path==='/chat/read'){lastRead=Math.max(lastRead,v.through);d={ok:true};}
 else if(path==='/chat/groups/'+group_id+'/members')d={ok:true};
 else if(path==='/storage/upload'){uploads++;d={id:'object-test'};}
 else if(path==='/chat'&&v){posts.push(v);const old=direct.find(x=>x.nonce===v.nonce);if(!old)direct.push({id:'m'+(direct.length+1),seq:direct.length+1,sender:'owner',recipient:'a',body:v.message,nonce:v.nonce,sent_at:'2026-11-22T03:03:00Z'});if(rejected){rejected=false;throw Error('Ответ потерян');}d={id:direct.at(-1).id};}
 else if(path==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{status:code,headers:{'Content-Type':'application/json'}})};
 window.confirm=()=>true;const RealURL=window.URL;window.URL=class extends RealURL{constructor(value,base){super(value,String(base).startsWith('about:blank')?'https://cactus.example/':base)}};
 window.WebSocket=class{constructor(){this.readyState=0;}close(){this.readyState=3;}};location.hash='messages/a';}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM'),args=['--no-sandbox'])
 for width in (375,1440):
  page=browser.new_page(viewport={'width':width,'height':850});page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate("document.documentElement.removeAttribute('data-link-boot')");page.evaluate(mock,dict(user=user,people=people,group_id=group_id));page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('[data-msg=m90]');assert page.locator('#chatlog [data-msg]').count()==40
  # Dates are independent of bubbles, one per day even when loading history.
  assert page.locator('#chatlog > .chat-date-label').count()==2
  assert page.locator('[data-msg] .chat-date-label').count()==0
  assert page.locator('[data-msg=m52]').evaluate("n=>n.classList.contains('chat-grouped')")
  assert page.locator('#chatlog > .chat-date-label').evaluate_all("nodes=>nodes.every(n=>Math.abs(n.getBoundingClientRect().x+n.offsetWidth/2-(n.parentElement.getBoundingClientRect().x+n.parentElement.clientWidth/2))<12)")
  message=page.locator('[data-msg=m90]');message.hover();message.locator('.chat-message-more').click();menu=page.locator('dialog.chat-context-menu');assert menu.is_visible();assert menu.locator('[data-menu-reaction]').count()==6
  assert menu.evaluate("n=>{const r=n.getBoundingClientRect();return r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}")
  assert not menu.locator('[data-menu-action=delete]').count();assert menu.locator('[data-menu-reaction] svg').count()==6
  assert page.locator('[data-msg=m88] [data-reaction="😂"] svg').count()==1
  assert page.locator('.reaction-arrived').count()==0
  page.evaluate("window.motionEvents=[];document.addEventListener('animationstart',e=>{if(e.animationName.startsWith('link-reaction-'))motionEvents.push(e.animationName)})")
  menu.locator('[data-menu-reaction="accepted"]').click();chip=page.locator('[data-msg=m90] [data-reaction="accepted"][aria-pressed=true]');chip.wait_for()
  page.wait_for_function("motionEvents.includes('link-reaction-draw')");page.wait_for_timeout(700);assert chip.locator('svg .reaction-draw').evaluate('n=>n.getAnimations().length')==0
  page.locator('#chatManual').click();page.wait_for_timeout(200);assert page.evaluate('motionEvents.length')==1
  page.evaluate("direct[89].reactions.push({emoji:'seen',count:1,mine:false})");page.locator('#chatManual').click();page.wait_for_function("motionEvents.includes('link-reaction-seen')")
  page.wait_for_timeout(700);assert page.evaluate('motionEvents.length')==2
  page.emulate_media(reduced_motion='reduce');page.evaluate("direct[89].reactions.push({emoji:'important',count:1,mine:false})");page.locator('#chatManual').click();page.wait_for_selector('[data-msg=m90] [data-reaction="important"]');page.wait_for_timeout(700);assert page.evaluate('motionEvents.length')==2
  page.emulate_media(reduced_motion='no-preference');chip.click();page.wait_for_selector('[data-msg=m90] [data-reaction="accepted"]',state='detached')
  page.wait_for_timeout(250);page.evaluate("document.querySelector('#chatlog').scrollTop=document.querySelector('#chatlog').scrollHeight");page.wait_for_function("(()=>{const l=document.querySelector('#chatlog');return l.scrollHeight-l.clientHeight-l.scrollTop<=1})()")
  page.evaluate("direct[89].reactions=[{emoji:'👍',count:1,mine:false},{emoji:'❤️',count:1,mine:false},{emoji:'🔥',count:1,mine:false},{emoji:'important',count:1,mine:false}]")
  page.locator('#chatManual').click();page.wait_for_function("['like','heart','flame','important'].every(n=>motionEvents.includes('link-reaction-'+n))")
  page.wait_for_timeout(800);assert page.locator('.reaction-arrived').count()==0;assert page.evaluate('motionEvents.length')==6
  message.locator('.chat-message-text').click(button='right');menu.wait_for()
  for theme in ('night','mint','ocean','dusk','glass'):
   page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
   assert menu.locator('[data-menu-reaction] svg').evaluate_all("nodes=>nodes.every(n=>Math.abs(n.getBoundingClientRect().width-24)<1&&getComputedStyle(n).stroke===getComputedStyle(n.parentElement).color)")
   assert menu.evaluate("n=>{const r=n.getBoundingClientRect();return r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}")
  menu.locator('[data-menu-action=reply]').click();assert page.locator('#quote').is_visible();page.locator('#unquote').click()
  # Own messages expose edit/delete; a menu closes on Escape.
  page.locator('[data-msg=m89]').hover();page.locator('[data-msg=m89] .chat-message-more').click();menu.wait_for();assert menu.locator('[data-menu-action=delete]').is_visible();page.keyboard.press('Escape');menu.wait_for(state='detached')
  print('PASS centered dates, grouping, floating menu, reaction add/remove, reply and permissions',width,flush=True)
  page.locator('#chatSearchToggle').click();page.locator('#chatMessageSearch').fill('Сообщение 75');assert page.locator('#chatSearchStatus').inner_text()=='1 / 1';page.wait_for_selector('[data-msg=m75].chat-highlight');page.locator('#chatSearchToggle').click()
  page.evaluate("window.mediaNode=document.querySelector('[data-msg=m89] audio')");page.evaluate("direct[88].read_at='2026-11-22T03:05:00Z'");page.locator('#chatManual').click();page.wait_for_function("document.querySelector('[data-msg=m89] [aria-label=Прочитано]')!==null");assert page.evaluate("mediaNode===document.querySelector('[data-msg=m89] audio')")
  page.locator('#history').click();page.wait_for_selector('[data-msg=m11]');assert page.locator('#chatlog [data-msg]').count()==80
  page.locator('#chatManual').click();assert page.locator('#chatlog [data-msg]').count()==80
  page.locator('#chatPin .pin-preview').click();page.wait_for_selector('[data-msg=m1]');page.locator('#chatLatest').click();page.wait_for_selector('[data-msg=m90]')
  inp=page.locator('#compose textarea');inp.fill('Черновик с вложением');page.locator('#compose input[type=file]').set_input_files({'name':'фото.png','mimeType':'image/png','buffer':b'\x89PNG\r\n\x1a\nexample'});assert page.locator('#chatFileSelected').is_visible();page.evaluate("location.hash='messages/b'");page.wait_for_function("document.querySelector('.chat-head-name h2')?.textContent==='Борис Петров'");page.evaluate("location.hash='messages/a'");page.wait_for_function("document.querySelector('#compose textarea')?.value==='Черновик с вложением'");assert page.locator('#chatFileSelected').is_visible()
  page.locator('#compose button[type=submit]').click();page.wait_for_function("posts.length===1 && document.querySelector('#chatSendStatus')?.textContent.includes('не подтверждён')");assert inp.input_value()=='Черновик с вложением';page.locator('#compose button[type=submit]').click();page.wait_for_function("posts.length===2 && document.querySelector('#chatSendStatus')?.textContent==='Отправлено'");assert page.evaluate('posts[0].nonce===posts[1].nonce && uploads===1');page.wait_for_selector('[data-msg=m91]');assert inp.input_value()==''
  # Contact filters work on both the desktop split view and the mobile index.
  page.evaluate("location.hash='messages'");page.locator('#chatUnreadFilter').wait_for();page.locator('#chatUnreadFilter').click();assert page.locator('a[href^="#groups/"]').is_visible();assert not page.locator('a[href="#messages/a"]').is_visible();assert not page.locator('a[href="#messages/b"]').is_visible();page.locator('#chatFilter').fill('Склад');assert 'Показано 1 из 3' in page.locator('#chatFilterCount').inner_text();page.locator('#chatFilter').fill('');page.locator('#chatUnreadFilter').click()
  # Group history must prepend rather than replace and stay in place after refresh.
  page.evaluate("location.hash='groups/'+"+json.dumps(group_id));page.wait_for_selector('[data-msg=g90]');page.locator('#history').click();page.wait_for_selector('[data-msg=g11]');page.locator('#chatManual').click();assert page.locator('#chatlog [data-msg]').count()==80
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,page.evaluate('document.documentElement.scrollWidth'));page.evaluate('window.scrollTo(0,0)');page.wait_for_timeout(300);assert page.evaluate("document.querySelector('#compose').getBoundingClientRect().bottom <= (innerWidth<1000?document.querySelector('#mobileNav').getBoundingClientRect().top:innerHeight)+1"),(width,page.evaluate("({compose:document.querySelector('#compose').getBoundingClientRect().bottom,nav:document.querySelector('#mobileNav').getBoundingClientRect().top})"))
  # Incoming messages after a long outage: pull forward every page, no gaps.
  page.evaluate("group.push(...Array.from({length:85},(_,i)=>({id:'g'+(91+i),seq:91+i,sender_id:'a',content:'Новое '+i,sent:'2026-11-22T03:10:00Z'})))");page.locator('#chatManual').click();page.wait_for_selector('[data-msg=g175]');assert page.locator('#chatlog [data-msg]').count()==165
  assert not errors,errors;print('PASS messenger',width,'history, original media node, pin jump, draft/navigation, retry/attachment, group catch-up',flush=True)
  page.screenshot(path='/tmp/cactus-messenger-'+str(width)+'.png');page.close()
 browser.close()
