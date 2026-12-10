"""Offline real Chromium: menu text, hover feedback and real outline geometry."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1500,'height':1000},reduced_motion='no-preference');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.evaluate("""()=>{const values=new Map([['cactus-graphics','hd'],['cactus-motion','on'],['cactus.desktopNav',JSON.stringify({width:200,mode:'full'})]]);Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}})}""")
 page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'});page.add_script_tag(content=ns['app'],type='module');page.locator('#smartHome').wait_for();page.wait_for_timeout(500)
 for theme in ['night','mint','ocean','dusk','glass']:
  page.evaluate('t=>document.documentElement.dataset.theme=t',theme)
  doc=page.locator('#desktopNav a[href="#paperwork"]>span:not(.nav-icon)').first
  assert doc.count()==1
  m=doc.evaluate('e=>({text:e.textContent,width:e.clientWidth,scroll:e.scrollWidth,height:e.getBoundingClientRect().height,line:parseFloat(getComputedStyle(e).lineHeight),white:getComputedStyle(e).whiteSpace})')
  assert m['white']=='nowrap' and m['height']<=m['line']+1 and m['scroll']<=m['width']+1,(theme,m)
  for selector in ['#desktopNav a[href="#paperwork"]','#desktopNav details.compact-nav-group>summary','.smart-action','.workspace-browser-tab.active']:
   item=page.locator(selector).first;page.mouse.move(1400,950);page.wait_for_timeout(270)
   get=lambda:item.evaluate('e=>({shadow:getComputedStyle(e).boxShadow,border:getComputedStyle(e).borderColor,w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})')
   before=get();item.hover();page.wait_for_timeout(300);after=get()
   assert after['shadow']!='none' and after['shadow']!=before['shadow'],(theme,selector,before,after)
   assert abs(before['w']-after['w'])<1 and abs(before['h']-after['h'])<1,(theme,selector,before,after)
  print('PASS',theme,'one-line paperwork, hover on 4 types',flush=True)
 page.mouse.move(1400,950);page.locator('#desktopNav a[href="#paperwork"]').hover();page.wait_for_timeout(300)
 if os.environ.get('CACTUS_HOVER_SCREENSHOT'):page.screenshot(path=os.environ['CACTUS_HOVER_SCREENSHOT'])
 assert not errors,errors
 browser.close()
