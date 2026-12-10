"""UI hotfix: exercise the shipped startup bundle and CSS with synthetic API."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':920},reduced_motion='no-preference');page.set_default_timeout(7000)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.evaluate("""()=>{const v=new Map([['cactus-motion','on'],['cactus-graphics','hd']]);Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>v.get(k)??null,setItem:(k,x)=>v.set(k,String(x)),removeItem:k=>v.delete(k)}})}""")
 page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'});page.add_script_tag(content=(here.parent/'public/app-fast.mjs').read_text(),type='module');page.locator('#smartHome').wait_for()
 page.locator('#desktopNavToggle').click();page.wait_for_timeout(300)
 summary=page.locator('#desktopNav .compact-nav-group>summary').first;summary.hover();fly=page.locator('#compactNavFlyout');fly.wait_for();page.wait_for_timeout(200)
 rect=fly.bounding_box();assert rect['x']>=55 and rect['x']+rect['width']<=1440 and rect['y']>=0 and rect['y']+rect['height']<=920,rect
 assert fly.locator('a').count()==summary.locator('..').locator('.compact-nav-links>a').count()>0
 fly.locator('a').first.hover();page.wait_for_timeout(350);assert fly.is_visible();page.keyboard.press('Escape');assert not fly.is_visible()
 summary.press('ArrowRight');assert fly.is_visible();page.keyboard.press('Escape');assert not fly.is_visible()
 print('PASS compact hover, pointer transfer, keyboard, bounds',flush=True)
 page.evaluate("location.hash='settings'");page.locator('#theme+.cl-select-trigger').wait_for();trigger=page.locator('#theme+.cl-select-trigger')
 page.evaluate("window.nativeThemeClicks=0;document.querySelector('#theme').addEventListener('click',()=>nativeThemeClicks++)")
 for theme in ['mint','ocean','dusk','glass','night']:
  trigger.click();options=page.locator('.cl-select-options:popover-open');options.wait_for();options.locator('[role=option]').nth(['night','mint','ocean','dusk','glass'].index(theme)).click();page.wait_for_function('(t)=>document.documentElement.dataset.theme===t',arg=theme)
  assert page.locator('.cl-select-options:popover-open').count()==0
  assert page.evaluate('nativeThemeClicks')==0,'Native select activation after custom option click'
  assert page.evaluate("document.activeElement.classList.contains('cl-select-trigger')")
  assert page.evaluate("Array.from(document.querySelectorAll('.cl-select-options')).every(x=>getComputedStyle(x).display==='none')")
 print('PASS five themes via real popover, no orphan window',flush=True)
 tab=page.locator('.workspace-browser-tab.active');tab.hover();assert tab.evaluate("el=>getComputedStyle(el).overflow")=='hidden'
 assert tab.locator('button').evaluate_all("els=>els.every(x=>getComputedStyle(x).boxShadow==='none'&&getComputedStyle(x).transform==='none')")
 assert page.evaluate("getComputedStyle(document.querySelector('#desktopNav'),'::after').animationName")=='hd-edge-drift'
 page.evaluate("window.dispatchEvent(new Event('blur'))");assert page.evaluate("getComputedStyle(document.querySelector('#desktopNav'),'::after').animationPlayState")=='paused'
 page.evaluate("window.dispatchEvent(new Event('focus'))");page.locator('#motionEnabled').uncheck();assert page.evaluate("getComputedStyle(document.querySelector('#desktopNav'),'::after').animationName")=='none'
 assert not errors,errors
 print('PASS tab geometry, HD edge motion and pause',flush=True);browser.close()
