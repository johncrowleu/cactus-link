"""Mobile viewport tests with synthetic API responses, not a live Cloudflare test.
Run: python -m pip install playwright; python -m playwright install chromium;
python tests/browser-smoke.py. CACTUS_CHROMIUM may point to an installed Chromium.
"""
from playwright.sync_api import sync_playwright,expect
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
window.direct[89].reply='Сообщение 1';window.direct[89].reply_seq=1;
window.direct[88].file_name='voice.mp3';window.direct[88].file_mime='audio/mpeg';window.direct[88].sender='owner';window.direct[88].recipient='a';
window.fetch=async (input,opts)=>{const url=new URL(String(input),'https://cactus.example/');const path=url.pathname.replace(/^\/api/,'');let d={},code=200;
 const v=opts?.method==='POST'&&typeof opts.body==='string'?JSON.parse(opts.body):null;
 if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{}};
 else if(path==='/chat'&&!v)d=[{...people[0],unread:Math.max(0,90-lastRead),last_at:'2026-11-22T03:00:00Z',last_text:'Сообщение 90',last_sender:'a',last_seq:90},people[1]];
 else if(path==='/chat/groups')d=[{id:group_id,title:'Склад',owner_id:'owner',unread:90,last_at:'2026-11-22T01:00:00Z',last_text:'Группа 90',last_sender:'a',last_seq:90}];
 else if(path==='/chat/thread'||path==='/chat/groups/'+group_id){if(!roomOnline)throw Error('offline');const isGroup=path.includes('/groups/'),rows=isGroup?group:direct;const before=url.searchParams.has('before')?Number(url.searchParams.get('before')):Infinity,after=url.searchParams.has('after')?Number(url.searchParams.get('after')):null;
 const eligible=rows.filter(x=>x.seq<before&&(after===null||x.seq>after));const messages=after===null?eligible.slice(-40):eligible.slice(0,40);d={messages,before:after===null&&eligible.length>40?messages[0].seq:null,after:after!==null&&eligible.length>40?messages.at(-1).seq:null,pin:isGroup?null:{id:'m1',seq:1,text:'Сообщение 1'},group:{id:group_id,owner_id:'owner',last_read_seq:0},members:[{id:'a',name:'Анна Иванова',last_read_seq:0},{id:'owner',name:'Владелец',last_read_seq:0}]};}
 else if(path==='/chat/read'){lastRead=Math.max(lastRead,v.through);d={ok:true};}
 else if(path==='/chat/groups/'+group_id+'/members')d={ok:true};
 else if(path==='/storage/upload'){uploads++;d={id:'object-test'};}
 else if(path==='/chat'&&v){posts.push(v);const old=direct.find(x=>x.nonce===v.nonce);if(!old)direct.push({id:'m'+(direct.length+1),seq:direct.length+1,sender:'owner',recipient:'a',body:v.message,nonce:v.nonce,sent_at:'2026-11-22T03:03:00Z'});if(rejected){rejected=false;throw Error('Ответ потерян');}d={id:direct.at(-1).id};}
 else if(path==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{status:code,headers:{'Content-Type':'application/json'}})};
 window.confirm=()=>true;const RealURL=window.URL;window.URL=class extends RealURL{constructor(value,base){super(value,String(base).startsWith('about:blank')?'https://cactus.example/':base)}};
 window.WebSocket=class{constructor(){this.readyState=0;}close(){this.readyState=3;}};location.hash='messages/a';}'''
# The same actual application is exercised with touch emulation and a resized viewport.
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in (320,360,375,430):
  page=browser.new_page(viewport={'width':width,'height':850},is_mobile=True,has_touch=True,device_scale_factor=1,reduced_motion='reduce');page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock,dict(user=user,people=people,group_id=group_id));page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('[data-msg=m90]');page.wait_for_function('document.documentElement.style.getPropertyValue("--mobile-vv-height")!==""')
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,'overflow')
  nav=page.locator('#mobileNav');assert nav.is_visible(); composer=page.locator('#compose textarea');composer.fill('Текст с клавиатуры');composer.focus();page.set_viewport_size({'width':width,'height':440});page.wait_for_function('document.documentElement.hasAttribute("data-mobile-keyboard")');assert not nav.is_visible();
  assert page.evaluate('document.querySelector("#compose").getBoundingClientRect().bottom <= visualViewport.offsetTop+visualViewport.height+2'),(width,page.evaluate('({bottom:document.querySelector("#compose").getBoundingClientRect().bottom,height:visualViewport.height,top:visualViewport.offsetTop,scroll:scrollY})'))
  assert page.locator('#compose button[type=submit]').bounding_box()['height']>=43
  assert composer.input_value()=='Текст с клавиатуры';page.set_viewport_size({'width':width,'height':850});page.wait_for_function('!document.documentElement.hasAttribute("data-mobile-keyboard")');assert nav.is_visible();composer.blur();page.locator('#openSections').click();assert page.locator('#sectionMenu').is_visible();assert page.locator('#sectionMenu a[href="#sessions"]').count()==1;page.locator('#sectionMenu form button').click();assert not page.locator('#sectionMenu').is_visible()
  # Insert a representative wide table through the same dynamic DOM path as accounting.
  page.evaluate("""()=>{const el=document.createElement('section');el.className='panel';el.id='fixture-table';el.innerHTML='<h2>Широкая таблица</h2><div class="summary-scroll"><table style="min-width:900px"><tbody><tr><td>Сотрудник</td><td>Данные</td></tr></tbody></table></div>';document.querySelector('#root .page').append(el)}""")
  bar=page.locator('#fixture-table .mobile-table-tools');bar.wait_for();prev=bar.locator('button').first;next=bar.locator('button').last;assert prev.is_disabled() and next.is_enabled();next.click();page.wait_for_function('document.querySelector("#fixture-table .summary-scroll").scrollLeft>0');expect(prev).to_be_enabled();page.locator('#fixture-table .summary-scroll').evaluate('(e)=>e.scrollLeft=e.scrollWidth');page.wait_for_function('document.querySelector("#fixture-table .mobile-table-tools small").textContent==="100%"');expect(next).to_be_disabled();prev.click();page.wait_for_function('document.querySelector("#fixture-table .mobile-table-tools small").textContent!=="100%"');page.locator('#fixture-table').evaluate('(e)=>e.remove()');assert not errors,errors
  print('PASS mobile',width,'touch, keyboard resize, composer, menu, wide table',flush=True);page.close()
 # Limited employee: navigation promotes only existing allowed sections.
 employee={**user,'id':'a','name':'Анна','role':'employee','owner':False,'rootOwner':False,'canTasks':False,'canChat':False,'canQuiz':False,'canDirectory':False,'canDocs':False,'canEvents':False,'policy':{'scopes':{'time.read':'self','vacation.read':'self'},'switches':{}}}
 page=browser.new_page(viewport={'width':375,'height':850},is_mobile=True,has_touch=True);page.set_content(html);page.evaluate(mock,dict(user=employee,people=people,group_id=group_id));page.evaluate("location.hash='home'");page.add_script_tag(content=code('app.mjs'),type='module');page.locator('#openSections').wait_for();assert page.locator('#mobileNav a[href="#vacation"]').count()==1;assert page.locator('#mobileNav a[href="#timesheet"]').count()==1;assert page.locator('#mobileNav a[href="#messages"]').count()==0;assert page.locator('#mobileNav a[href="#tasks"]').count()==0;print('PASS limited role navigation',flush=True);page.close();browser.close()
