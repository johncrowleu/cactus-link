"""Offline geometry regression using actual browser source modules and synthetic API.
Run: python tests/browser-settings-10.py (Python Playwright + Chromium).
Optional CACTUS_SCREENSHOTS directory; no live account or external requests.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit,unquote
import json,mimetypes,sys,re,base64,posixpath,os
root=Path(__file__).resolve().parents[1]/'public'
output=Path(os.environ['CACTUS_SCREENSHOTS']) if 'CACTUS_SCREENSHOTS' in os.environ else None
if output: output.mkdir(parents=True,exist_ok=True)
people=[{'id':'p1','name':'Алексей Александрович Петров','last_at':'2026-11-30T06:17:00Z','last_text':'Привет!','last_sender':'me','unread':0},{'id':'p2','name':'Ирина Сергеевна Иванова','unread':1}]
messages=[{'id':'m1','seq':1,'sender':'p1','recipient':'me','body':'Доброе утро! Документы готовы?','sent_at':'2026-11-30T06:17:00Z','read_at':'2026-11-30T06:18:00Z'},{'id':'m2','seq':2,'sender':'me','recipient':'p1','body':'Да, всё готово. Отправлю сегодня.','sent_at':'2026-11-30T06:18:00Z'},{'id':'m3','seq':3,'sender':'me','recipient':'p1','body':'','sticker_id':'cactus:hello','sent_at':'2026-11-30T06:19:00Z'}]
def serve(route):
 u=urlsplit(route.request.url); path=unquote(u.path)
 if path.startswith('/api/'):
  if path=='/api/bootstrap': data={'user':{'id':'me','name':'Тестовый пользователь','role':'admin','owner':True,'rootOwner':True,'theme':'glass','scopes':[],'features':[]},'notifications':{'unread':0,'chatUnread':0,'items':[]},'onboarding':{'status':'completed'}}
  elif path=='/api/chat':data=people
  elif path=='/api/chat/groups':data=[]
  elif path=='/api/chat/thread':data={'messages':messages,'before':None,'pin':None}
  elif path=='/api/push/feed':data={'cursor':0,'items':[],'events':[],'unread':0,'chatUnread':0}
  elif path=='/api/chat/stickers':data={'packs':[]}
  elif path=='/api/passkeys':data=[]
  else:data={'available':False,'items':[],'unread':0}
  route.fulfill(json=data);return
 f=root/('index.html' if path=='/' else path.lstrip('/'))
 if f.is_file():
  typ='text/javascript' if f.suffix in ('.mjs','.js') else mimetypes.guess_type(str(f))[0] or 'application/octet-stream'
  route.fulfill(body=f.read_bytes(),content_type=typ)
 else:route.fulfill(status=404,body='not found')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
 for w,h in [(1920,1080),(1280,800),(390,844)]:
  page=b.new_page(viewport={'width':w,'height':h},device_scale_factor=1,service_workers='block',has_touch=w<1000)
  errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
  html=(root/'index.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S);html=re.sub(r'<link\b[^>]*>','',html);html=html.replace(' data-link-boot','').replace('<head>','<head><base href="https://cactus.example/">')
  css=(root/'cactus-bundle.css').read_text()
  page.route('https://cactus.example/**',serve)
  page.set_content(html,wait_until='domcontentloaded')
  page.add_style_tag(content=css)
  modules={}
  for f in root.rglob('*.mjs'):
   if 'pdf-runtime' in str(f) or f.name in ['app-fast.mjs','inventory-import.mjs','report-workbook.mjs']:continue
   name=str(f.relative_to(root));src=f.read_text()
   def imp(m):
    q,rel=m.group(1),m.group(2);target=posixpath.normpath(posixpath.join(posixpath.dirname(name),rel.split('?')[0]));return q+'cactus/'+target+q
   src=re.sub(r"(['\"])(\.{1,2}/[^'\"\s]+\.mjs(?:\?[^'\"\s]*)?)\1",imp,src);modules['cactus/'+name]=src
  assets={'/stickers/cactus-hello.webp':'data:image/webp;base64,'+base64.b64encode((root/'stickers/cactus-hello.webp').read_bytes()).decode()}
  page.evaluate('''async ({modules,people,messages,assets})=>{
  const storage=new Map(Object.entries({'cactus-look':'glass','cactus-graphics':'hd','cactus-motion':'off','cactus-motion-sound':'off'}));
  const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),clear:()=>storage.clear()};Object.defineProperty(window,'localStorage',{value:store});Object.defineProperty(window,'sessionStorage',{value:store});
  location.hash='#settings';document.documentElement.dataset.theme='glass';document.documentElement.dataset.graphics='hd';document.documentElement.dataset.motion='off';
  window.fetch=async (url,options)=>{let path=String(url).split('?')[0],data={available:false,items:[],unread:0};if(path==='/api/bootstrap')data={user:{id:'me',name:'Тестовый пользователь',role:'admin',owner:true,rootOwner:true,theme:'glass',scopes:[],features:[]},notifications:{unread:0,chatUnread:0,items:[]},onboarding:{status:'completed'}};else if(path==='/api/chat')data=people;else if(path==='/api/chat/groups')data=[];else if(path==='/api/chat/thread')data={messages,before:null,pin:null};else if(path==='/api/push/feed')data={cursor:0,items:[],events:[],unread:0,chatUnread:0};else if(path==='/api/chat/stickers')data={packs:[]};else if(path==='/api/passkeys')data=[];return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}})};
  const map={imports:{}};for(const [name,source] of Object.entries(modules))map.imports[name]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));const script=document.createElement('script');script.type='importmap';script.textContent=JSON.stringify(map);document.head.append(script);
  new MutationObserver(()=>{for(const img of document.querySelectorAll('img[src]')){const v=assets[img.getAttribute('src')];if(v)img.src=v;}}).observe(document.body,{subtree:true,childList:true});
  await import('cactus/app.mjs');}''',{'modules':modules,'people':people,'messages':messages,'assets':assets})
  page.locator('.appearance-panel').wait_for(timeout=7000)
  page.wait_for_timeout(200)
  page.evaluate("document.documentElement.dataset.desktopNavMode='compact'")
  for theme in ['glass','mint','ocean','night','dusk']:
   page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
   d=page.evaluate('''()=>{const r=s=>{let e=document.querySelector(s),b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,bottom:b.bottom,right:b.right}};return {doc:document.documentElement.scrollWidth,win:innerWidth,appearance:r('.appearance-panel'),notice:r('#notificationSettings'),crumb:r('.workspace-crumbs'),title:r('.page-heading'),hd:r('#graphicsHD')}}''')
   assert d['doc']<=w+1,(w,theme,d)
   assert abs(d['appearance']['x']-d['notice']['x'])<1 and abs(d['appearance']['w']-d['notice']['w'])<1,(w,theme,d)
   assert d['hd']['w']==46 and d['hd']['h']==26,(w,theme,d)
   assert d['title']['y']>=d['crumb']['bottom']-1,(w,theme,d)
  page.evaluate("document.documentElement.dataset.theme='glass'")
  toggle=page.locator('#graphicsHD');before=toggle.is_checked();toggle.click();assert toggle.is_checked()!=before;toggle.click();assert toggle.is_checked()==before
  if output:page.screenshot(path=str(output/f'CACTUS_LINK_26.12.20_settings_{w}.png'))
  print('PASS',w,h,'5 themes, settings geometry and HD toggle',errors,flush=True)
  page.close()
 b.close()
