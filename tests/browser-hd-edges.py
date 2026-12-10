"""Verify live HD gradients on a normal route, with actual browser animation progress."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900},reduced_motion='no-preference');errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.evaluate("""()=>{const values=new Map([['cactus-graphics','hd'],['cactus-motion','on']]);Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}})}""")
 page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'});page.add_script_tag(content=ns['app'],type='module');page.locator('#smartHome').wait_for();page.evaluate("location.hash='settings'");page.locator('#graphicsHD').wait_for()
 def styles():return page.evaluate("""()=>{let h=document.querySelector('header'),n=document.querySelector('#desktopNav'),l=n.querySelector('.brand svg');return [getComputedStyle(h),getComputedStyle(n),getComputedStyle(l)].map(s=>({name:s.animationName,play:s.animationPlayState,border:s.borderColor,shadow:s.boxShadow,opacity:s.opacity}))}""")
 def no_strips():return page.evaluate("""()=>['header','#desktopNav'].every(q=>getComputedStyle(document.querySelector(q),'::after').content==='none')""")
 a=styles();page.wait_for_timeout(850);b=styles();print(a,b,flush=True)
 assert no_strips()
 assert all(x['name'] in ['hd-finish-contour','hd-logo-breathe'] and x['play']=='running' for x in a),a
 assert all(x['border']!=y['border'] or x['shadow']!=y['shadow'] for x,y in zip(a[:2],b[:2])),(a,b)
 for theme in ['night','mint','ocean','dusk','glass']:
  page.locator('#theme').select_option(theme,force=True);page.wait_for_function('(t)=>document.documentElement.dataset.theme===t',arg=theme)
  assert all(x['play']=='running' for x in styles()),styles();assert no_strips()
 page.locator('#motionEnabled').uncheck();assert all(x['name']=='none' for x in styles()),styles();page.locator('#motionEnabled').check();page.wait_for_function("document.documentElement.dataset.hdPageActive==='true'");assert all(x['play']=='running' for x in styles())
 page.evaluate("window.dispatchEvent(new Event('blur'))");assert all(x['play']=='paused' for x in styles());page.evaluate("window.dispatchEvent(new Event('focus'))");assert all(x['play']=='running' for x in styles())
 page.emulate_media(reduced_motion='reduce');assert all(x['name']=='none' for x in styles()),styles()
 assert not errors,errors
 browser.close();print('PASS: actual contour color/shadow pulse, no strips, logo, all 5 themes, motion toggle, blur and system reduced motion')
