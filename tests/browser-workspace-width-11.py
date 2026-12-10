"""Shared workspace canvas regression; uses actual bundled CSS and representative route markup."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]/'public'
css=(root/'cactus-bundle.css').read_text()
routes={'messages':'<div class="chat-grid chat-index"><section class="panel contacts"></section><section class="panel chat-conversation"></section></div>', 'settings':'<section class="panel appearance-panel"></section><section class="panel" id="notificationSettings"></section>', 'home':'<section class="panel"></section>', 'accounting':'<section class="panel"></section>', 'timesheet':'<section class="panel"><div class="table-scroll"></div></section>', 'revisionCabinet':'<section class="panel rv-monitor"></section>', 'tasks':'<section class="panel"></section>', 'transport':'<div class="transport-page"><section class="panel"></section></div>', 'staff':'<section class="panel"></section>', 'documents':'<section class="panel"></section>'}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1920,'height':1080})
 page.set_content('<html data-theme="glass" data-graphics="standard" data-desktop-nav-mode="compact"><body class="signed-in"><header><div class="container top"></div></header><aside id="desktopNav"></aside><main class="container"><div id="root"></div></main></body></html>')
 page.add_style_tag(content=css)
 page.add_style_tag(content="*,*::before,*::after{transition:none!important;animation:none!important}")
 count=0
 for w in [1000,1280,1440,1920,2560,3440]:
  page.set_viewport_size({'width':w,'height':1080})
  for mode in ['compact','full']:
   for theme in ['glass','mint','ocean','night','dusk']:
    page.evaluate('([mode,theme])=>Object.assign(document.documentElement.dataset,{desktopNavMode:mode,theme})',[mode,theme])
    expected=None
    for route,markup in routes.items():
     d=page.evaluate('''([route,markup])=>{document.querySelector('#root').innerHTML=`<div class="page" data-route="${route}">${markup}</div>`;const r=s=>{const el=document.querySelector(s),b=el.getBoundingClientRect();return [b.x,b.width,b.right]};return {page:r('#root>.page'),root:r('#root'),main:r('main'),nav:r('#desktopNav'),transport:route==='transport'?r('.transport-page'):null,scroll:document.documentElement.scrollWidth}}''',[route,markup])
     if expected is None: expected=d['page']
     assert all(abs(a-b)<1 for a,b in zip(d['page'],expected)),(w,mode,theme,route,d,expected)
     assert abs(d['root'][1]-d['page'][1])<1 and d['page'][1]<=1660.1 and d['scroll']<=w+1,(w,mode,theme,route,d)
     assert d['page'][0]>d['main'][0] and d['page'][2]<d['main'][2],(w,mode,theme,route,d)
     if d['transport']:assert abs(d['transport'][1]-d['page'][1])<1,(w,mode,theme,d)
     count+=1
  print('PASS desktop',w,flush=True)
 for w in [360,390,768,999]:
  page.set_viewport_size({'width':w,'height':844})
  for route,markup in routes.items():
   d=page.evaluate('''([route,markup])=>{document.querySelector('#root').innerHTML=`<div class="page" data-route="${route}">${markup}</div>`;return {width:document.querySelector('.page').getBoundingClientRect().width,scroll:document.documentElement.scrollWidth}}''',[route,markup])
   assert d['width']<=w and d['scroll']<=w+1,(w,route,d)
   count+=1
  print('PASS mobile',w,flush=True)
 page.set_viewport_size({'width':1920,'height':1080})
 page.evaluate("document.body.classList.remove('signed-in');document.querySelector('#root').innerHTML='<section class=\"login\"></section>'")
 assert page.locator('#root').bounding_box()['width']<=460.1
 print('PASS',count,'route / viewport / theme / rail combinations; login unchanged',flush=True)
 b.close()
