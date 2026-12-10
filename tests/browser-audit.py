"""Chromium session and delayed document regression; server authorization is in audit-release.test.mjs."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import re,base64,posixpath,os
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
 s=(root/name).read_text()
 return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>');html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html);html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
app=code('app.mjs')
mock=r'''()=>{
window.current='me';window.expired=false;window.failLogout=false;window.requests=[];window.created=0;
URL.createObjectURL=()=>{created++;return 'blob:http://127.0.0.1:8765/mock'};
window.fetch=async(path,opts={})=>{const url=new URL(path,'https://fake.invalid'),p=url.pathname.replace(/^\/api/,'');requests.push({p,employee:opts.headers?.['X-Cactus-Employee']||null});
let user={id:current,name:current,role:'admin',owner:true,rootOwner:true,theme:'mint',canDocs:true,policy:{scopes:{},switches:{}}},d={},status=200;
if(p==='/bootstrap')d={user,notifications:{items:[],unread:0},profile:{name:user.name},onboarding:{version:1,status:'completed'},quizzes:{assigned:[]}};
else if(p==='/login'){current='next';d={user:{id:current}};expired=false;}
else if(p==='/home')d={today:'2026-11-22',leave:{items:[]}};
else if(p==='/documents')d={templates:[{id:'doc1',title:'Документ',fields:[]}],employees:[{id:current,name:current}],printIds:[current],generateIds:[current]};
else if(p==='/documents/doc1/generate'){const res=new Response('PDF');res.blob=()=>new Promise(resolve=>window.finishBlob=()=>resolve(new Blob(['PDF'])));return res;}
else if(p==='/logout'&&failLogout){status=503;d={error:'Нет связи'};}
else if(p==='/push/feed'){if(expired){status=401;d={error:'Сессия истекла'};}else d={events:[],cursor:0};}
return new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});};location.hash='documents';}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [375,1440]:
  ctx=browser.new_context(viewport={'width':width,'height':800});page=ctx.new_page();page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.evaluate(mock);page.add_script_tag(content=app,type='module');page.locator('a[href="#documents/doc1"]').click();page.locator('#hrQuickPdf').click();page.wait_for_function('typeof finishBlob==="function"');assert page.evaluate('requests.some(x=>x.p==="/documents/doc1/generate"&&x.employee==="me")');page.evaluate('location.hash="home"');page.locator('#smartHome').wait_for();page.evaluate('finishBlob()');page.wait_for_timeout(100);assert page.evaluate('created===0');print('PASS',width,'delayed document discarded',flush=True)
  page.evaluate("const d=document.createElement('dialog');d.id='privateDialog';d.textContent='Private';document.body.append(d);d.showModal();document.getElementById('calcResult').textContent='54321';");page.evaluate("window.dispatchEvent(new StorageEvent('storage',{key:'cactus-session-change',newValue:'test'}))");page.locator('#login').wait_for();assert page.locator('#privateDialog').count()==0;assert page.locator('#calcResult').text_content()=='0';print('PASS',width,'storage event clears dialogs and calculator',flush=True)
  page.locator('#login [name=email]').fill('next');page.locator('#login [name=password]').fill('password');page.locator('#login button').click();page.locator('#smartHome').wait_for();assert page.evaluate('requests.some(x=>x.p==="/bootstrap"&&x.employee==="next")');page.evaluate('failLogout=true');page.locator('#accountToggle').click();page.locator('#menuLogout').click();page.get_by_text('Нет связи',exact=True).wait_for();assert page.locator('#smartHome').is_visible();print('PASS',width,'failed logout retains session',flush=True)
  page.evaluate('expired=true;window.dispatchEvent(new Event("online"))');page.locator('#login').wait_for();assert not errors,errors;print('PASS',width,'401 clears active cabinet',flush=True);ctx.close()
 browser.close()
