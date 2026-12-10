"""Actual app with embedded browser modules, synthetic API and device storage."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
def setup(page,saved=None):
 page.evaluate("""(saved)=>{const values=new Map(Object.entries(saved||{}));Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}})}""",saved)
 page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'});page.add_script_tag(content=ns['app'],type='module')
 page.locator('#smartHome').wait_for()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in map(int,os.environ.get('CACTUS_WIDTHS','375,768,1440').split(',')):
  context=browser.new_context(viewport={'width':width,'height':920},service_workers='block',reduced_motion='no-preference')
  page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));setup(page);page.evaluate("location.hash='settings'");hd=page.locator('#graphicsHD');hd.wait_for();assert not hd.is_checked()
  # The source of the reveal is the actual checkbox, not a fixed screen corner.
  hd.check();page.wait_for_function("document.documentElement.dataset.graphics==='hd'");assert page.evaluate("document.documentElement.dataset.hdTransition")=='in'
  box=hd.bounding_box();x=page.evaluate("parseFloat(document.documentElement.style.getPropertyValue('--hd-wave-x'))");assert abs(x-box['x']-box['width']/2)<2,(x,box)
  page.wait_for_function("!document.documentElement.dataset.hdTransition",timeout=6000)
  assert page.evaluate("localStorage.getItem('cactus-graphics')")=='hd'
  for theme in ['night','mint','ocean','dusk','glass']:
   page.locator('#theme').select_option(theme,force=True);page.wait_for_function('(t)=>document.documentElement.dataset.theme===t',arg=theme);page.wait_for_timeout(320)
   assert page.evaluate("document.documentElement.dataset.graphics")=='hd';assert hd.is_checked()
   page.evaluate("location.hash='home'");page.locator('#smartHome').wait_for();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,theme)
   assert page.locator('.smart-metric').first.evaluate('(el)=>getComputedStyle(el).boxShadow')!='none'
   if width in (375,1440) and theme in ('night','mint') and os.environ.get('CACTUS_SCREENSHOTS'):
    page.wait_for_timeout(450);page.screenshot(path=f'{os.environ["CACTUS_SCREENSHOTS"]}/hd-{theme}-{width}.png')
   if width==1440 and theme=='night':
    page.wait_for_timeout(500)
    motion=page.evaluate("""()=>document.getAnimations().map(a=>({name:a.animationName||'',timing:a.effect?.getTiming?.()||{},frames:a.effect?.getKeyframes?.()||[]})).filter(a=>a.name.startsWith('hd-'))""")
    paint=[a['name'] for a in motion if any(k in f for f in a['frames'] for k in ('backgroundPosition','background-position','boxShadow','box-shadow','filter','textShadow','text-shadow'))]
    assert not paint,paint
    assert sum(a['timing'].get('iterations')==float('inf') for a in motion)<=8
    page.evaluate("window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'})");page.wait_for_function("document.querySelector('.smart-metric')?.dataset.hdVisible==='false'")
    assert page.locator('.smart-metric').first.evaluate("el=>getComputedStyle(el,'::after').animationPlayState")=='paused'
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})");page.wait_for_function("document.querySelector('.smart-metric')?.dataset.hdVisible==='true'")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    assert page.evaluate("document.documentElement.dataset.hdPageActive")=='false'
    assert page.locator('.smart-metric').first.evaluate("el=>getComputedStyle(el,'::after').animationPlayState")=='paused'
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    assert page.evaluate("document.documentElement.dataset.hdPageActive")=='true'
   page.evaluate("location.hash='settings'");hd.wait_for()
  # Disable, reverse reveal, restore, reload; no server write for graphics.
  hd.uncheck();page.wait_for_function("document.documentElement.dataset.graphics==='standard'");assert page.evaluate("document.documentElement.dataset.hdTransition")=='out';page.wait_for_function("!document.documentElement.dataset.hdTransition",timeout=6000)
  hd.check();page.wait_for_function("!document.documentElement.dataset.hdTransition && document.documentElement.dataset.graphics==='hd'",timeout=6000)
  saved=page.evaluate("localStorage.getItem('cactus-graphics')");page.close();page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));setup(page,{'cactus-graphics':saved});hd=page.locator('#graphicsHD');assert page.evaluate("document.documentElement.dataset.graphics")=='hd'
  page.evaluate("location.hash='settings'");hd.wait_for();assert hd.is_checked();page.locator('#motionEnabled').uncheck();hd.uncheck();assert page.evaluate("document.documentElement.dataset.graphics")=='standard';assert page.evaluate("!document.documentElement.dataset.hdTransition")
  hd.check();assert page.evaluate("getComputedStyle(document.body,'::after').animationName")=='none'
  assert page.evaluate("document.getAnimations().filter(a=>(a.animationName||'').startsWith('hd-')).length")==0
  assert not errors,errors;print('PASS HD: five themes, enable/reverse, persistence, no overflow, composited motion, offscreen/blur pause, motion-off',width,flush=True);context.close()
 # Reduced motion and legacy fallback.
 for reduced in (True,False):
  context=browser.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce' if reduced else 'no-preference');page=context.new_page();setup(page);page.evaluate("location.hash='settings'");page.locator('#graphicsHD').wait_for();page.evaluate('document.startViewTransition=undefined');page.locator('#graphicsHD').check();assert page.evaluate("document.documentElement.dataset.graphics")=='hd'
  if reduced:assert page.locator('.hd-fallback-wave').count()==0
  else:assert page.locator('.hd-fallback-wave').count()==1;page.wait_for_function("!document.querySelector('.hd-fallback-wave')",timeout=4000)
  assert page.evaluate("!document.documentElement.dataset.hdTransition");print('PASS', 'reduced motion' if reduced else 'legacy fallback',flush=True);context.close()
 browser.close()

