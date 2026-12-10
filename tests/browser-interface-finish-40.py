"""Actual Link DOM, mocked server: shared HD and task geometry in five themes."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [1440,375]:
  page=browser.new_page(viewport={'width':width,'height':920},reduced_motion='no-preference');page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.evaluate("""()=>{const values=new Map([['cactus-graphics','hd'],['cactus-motion','on'],['cactus.desktopNav',JSON.stringify({width:200,mode:'full'})]]);Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}})}""")
  page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'});page.add_script_tag(content=ns['app'],type='module');page.locator('#smartHome').wait_for();page.evaluate("location.hash='tasks'");page.locator('#taskOverdue').wait_for();page.wait_for_timeout(350)
  for theme in ['night','mint','ocean','dusk','glass']:
   page.evaluate('t=>document.documentElement.dataset.theme=t',theme);page.wait_for_timeout(300)
   result=page.evaluate('''()=>{const q=s=>document.querySelector(s),head=q('.task-head'),f=q('.task-quick-filters'),tab=q('.task-tabs');return {overflow:document.documentElement.scrollWidth-innerWidth,header:{shadow:getComputedStyle(head).boxShadow,margin:getComputedStyle(head).marginLeft,position:getComputedStyle(head).position},filters:[...f.children,...tab.children].map(e=>{let r=e.getBoundingClientRect(),a=e.parentElement.getBoundingClientRect();return {text:e.textContent,fit:e.scrollWidth<=e.clientWidth+1&&r.left>=a.left-1&&r.right<=a.right+1&&r.bottom<=a.bottom+1}}),animation:getComputedStyle(q('#openNewTask')).animationName,play:getComputedStyle(q('#openNewTask')).animationPlayState}}''')
   assert result['overflow']<=1 and all(x['fit'] for x in result['filters']),(width,theme,result)
   assert result['header']['shadow']=='none' and result['header']['position']=='static',result
   assert result['animation']=='hd-finish-silk' and result['play']=='running',result
   target=page.locator('.task-quick-filters>a');target.scroll_into_view_if_needed();target.hover();page.wait_for_timeout(150)
   get=lambda:target.evaluate('e=>{let s=getComputedStyle(e),r=e.getBoundingClientRect();return [s.animationName,s.backgroundPosition,s.boxShadow,r.width,r.height,s.animationPlayState]}')
   a=get();page.wait_for_timeout(300);b=get();assert a[0]=='hd-finish-silk' and a[5]=='running' and a[1]!=b[1] and a[3:5]==b[3:5],(width,theme,a,b)
   assert page.locator('body>header').evaluate("e=>getComputedStyle(e,'::after').content")=='none'
   if width==1440:
    page.mouse.move(800,800)
    nav=page.evaluate("""()=>[...document.querySelectorAll('#desktopNav .workspace-tabs a.btn:not([aria-current]),#desktopNav summary')].filter(e=>e.getBoundingClientRect().width>0).map(e=>{let s=getComputedStyle(e);return [e.innerText,s.borderColor,s.boxShadow]})""")
    assert all(x[1]=='rgba(0, 0, 0, 0)' and x[2]=='none' for x in nav),nav
    assert page.locator('#openNewTask').evaluate('e=>getComputedStyle(e).animationDuration')=='14s'
   print('PASS',width,theme,'task labels and live hover',flush=True)
  if width==1440:page.screenshot(path='/tmp/link40-tasks.png')
  page.locator('.task-quick-filters>a').click();page.wait_for_function("location.hash.includes('notifications')");print('PASS notification navigation',width,flush=True)
  assert not errors,errors
  page.close()
 browser.close()
