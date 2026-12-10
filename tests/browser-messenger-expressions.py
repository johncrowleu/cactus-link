"""Browser regression for emoji, stickers, private packs, Enter and touch reply."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import re,base64,posixpath,os
root=Path(__file__).resolve().parents[1]/'public'
user={'id':'owner','name':'Владелец','role':'admin','owner':True,'rootOwner':True,'canChat':True,'canTasks':True,'canQuiz':True,'canDirectory':True,'canDocs':True,'canEvents':True,'theme':'glass'}
peer={'id':'a','name':'Анна Иванова'}
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+(root/re.search(r'href="([^"]+)"',m[0])[1].split('?')[0].lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
mock=r'''({user,peer})=>{
 let serial=0;const uuid=()=> '11111111-1111-4111-8111-'+String(++serial).padStart(12,'0');if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:uuid});
 window.posts=[];window.uploads=0;window.messages=[{id:'m1',seq:1,sender:'a',recipient:'owner',body:'Привет! Как дела?',sent_at:'2026-11-23T03:00:00Z',read_at:null}];
 const built=[['hello','Привет'],['like','Отлично'],['love','С любовью'],['laugh','Смеюсь'],['think','Думаю'],['work','Работаю'],['celebrate','Празднуем'],['sleep','Сплю'],['hug','Обнимаю']];
 window.packs=[{id:'cactus-moods',title:'Кактус: настроения',builtIn:true,archived:false,stickers:built.map(([id,label])=>({id:'cactus:'+id,label,url:'/stickers/cactus-'+id+'.webp'}))}];
 window.fetch=async(input,opts)=>{const url=new URL(String(input),'https://cactus.example/'),path=url.pathname.replace(/^\/api/,'');const v=opts?.method==='POST'&&opts.headers?.['Content-Type']==='application/json'?JSON.parse(opts.body):null;let d={},status=200;
  if(path==='/me')d={user};else if(path==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{}};
  else if(path==='/chat'&&!v)d=[{...peer,unread:0,last_at:'2026-11-23T03:00:00Z',last_text:'Привет! Как дела?',last_sender:'a',last_seq:1}];
  else if(path==='/chat/groups')d=[];else if(path==='/chat/thread')d={messages,before:null,after:null,pin:null};
  else if(path==='/chat/stickers'&&!v)d={packs:packs.filter(p=>!p.archived),limits:{packs:20,stickers:60,bytes:2097152}};
  else if(path==='/chat/stickers/packs'&&v){const pack={id:'pack_'+uuid(),title:v.title,builtIn:false,archived:false,stickers:[]};packs.push(pack);d=pack;status=201;}
  else if(path.match(/^\/chat\/stickers\/packs\/pack_[a-f0-9-]+\/items$/)&&v){const pack=packs.find(p=>path.includes(p.id)),sticker={id:'stk_'+uuid(),label:v.label,url:'/api/chat/stickers/image/stk_'+uuid()};pack.stickers.push(sticker);d=sticker;status=201;}
  else if(path.match(/^\/chat\/stickers\/packs\/pack_[a-f0-9-]+\/archive$/)&&v){packs.find(p=>path.includes(p.id)).archived=true;d={ok:true};}
  else if(path==='/storage/upload'){uploads++;d={id:'obj_'+uuid()};status=201;}
  else if(path==='/chat'&&v){posts.push(v);const old=messages.find(m=>m.nonce===v.nonce);if(!old)messages.push({id:'m'+uuid(),seq:messages.length+1,sender:'owner',recipient:'a',body:v.message||'',sticker_id:v.sticker||null,file_name:v.file?'team.png':null,file_mime:v.file?'image/png':null,nonce:v.nonce,sent_at:'2026-11-23T03:05:00Z'});d={id:messages.at(-1).id};status=201;}
  else if(path==='/chat/read')d={ok:true};else if(path==='/push/feed')d={events:[],cursor:0};
  else if(path.startsWith('/chat/stickers/image/'))return new Response(new Uint8Array([137,80,78,71,13,10,26,10]),{headers:{'Content-Type':'image/png'}});
  return new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
 };
 window.confirm=()=>true;const RealURL=window.URL;window.URL=class extends RealURL{constructor(value,base){super(value,String(base).startsWith('about:blank')?'https://cactus.example/':base)}};window.WebSocket=class{constructor(){this.readyState=0}close(){this.readyState=3}};location.hash='messages/a';
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM'),args=['--no-sandbox'])
 for width in (375,1440):
  page=browser.new_page(viewport={'width':width,'height':850});page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock,dict(user=user,peer=peer));page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('[data-msg=m1]')
  page.locator('#chatEmoji').click();page.locator('#chatEmojiSearch').fill('Обнимаю');assert page.locator('[data-emoji="🤗"]').count()==1;page.locator('[data-emoji="🤗"]').click();assert page.locator('#compose textarea').input_value()=='🤗';page.locator('#chatExpressionClose').click()
  page.locator('#compose textarea').press('Shift+Enter');page.locator('#compose textarea').press('End');page.locator('#compose textarea').type('команда');assert len(page.evaluate('posts'))==0;page.locator('#compose textarea').press('Enter');page.wait_for_function('posts.length===1');assert page.evaluate('posts[0].message')=='🤗\nкоманда'
  page.locator('#compose textarea').fill('Черновик остаётся');page.locator('#compose input[type=file]').set_input_files({'name':'team.png','mimeType':'image/png','buffer':b'\x89PNG\r\n\x1a\nexample'})
  page.locator('#chatStickers').click();page.locator('[data-send-sticker="cactus:hello"]').click();page.wait_for_function('posts.length===2');assert page.evaluate('posts[1].sticker')=='cactus:hello';assert page.locator('#compose textarea').input_value()=='Черновик остаётся';assert page.locator('#chatFileSelected').is_visible();page.locator('#chatExpressionPicker').wait_for(state='hidden')
  page.locator('#chatStickers').click();page.locator('#chatManagePacks').click();page.locator('#newStickerPack input').fill('Команда');page.locator('#newStickerPack button').click();page.wait_for_selector('.chat-own-pack h3:text("Команда")')
  form=page.locator('[data-add-sticker]');form.locator('[name=label]').fill('Вместе');form.locator('[name=image]').set_input_files({'name':'team.png','mimeType':'image/png','buffer':b'\x89PNG\r\n\x1a\nexample'});form.locator('[type=submit]').click();page.wait_for_selector('.chat-own-stickers img[title="Вместе"]');assert page.evaluate('uploads')==1
  page.locator('.chat-pack-dialog [data-close]').click();page.locator('[data-sticker-pack^="pack_"]').click();custom=page.locator('[data-send-sticker^="stk_"]');custom.click();page.wait_for_function('posts.length===3');assert page.locator('#compose textarea').input_value()=='Черновик остаётся';assert page.locator('#chatFileSelected').is_visible();page.wait_for_function("document.querySelector('#chatSendStatus').textContent==='Стикер отправлен'")
  # A horizontal touch gesture replies without discarding the composer state.
  page.evaluate("document.querySelector('#chatlog').setPointerCapture=()=>{};const n=document.querySelector('[data-msg=m1]');n.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:7,pointerType:'touch',isPrimary:true,clientX:40,clientY:120}));n.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:7,pointerType:'touch',isPrimary:true,clientX:120,clientY:124}));n.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:7,pointerType:'touch',isPrimary:true,clientX:120,clientY:124}));")
  assert page.locator('#quote').is_visible();assert 'Привет! Как дела?' in page.locator('#quote').inner_text();assert page.locator('#compose textarea').input_value()=='Черновик остаётся'
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors
  page.locator('#chatStickers').click();page.wait_for_timeout(250);page.screenshot(path='/tmp/cactus-expressions-'+str(width)+'.png');print('PASS expressions',width,'emoji, Enter/Shift+Enter, sticker draft, custom pack, touch reply',flush=True);page.close()
 browser.close()
