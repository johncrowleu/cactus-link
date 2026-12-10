from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1366,'height':768},reduced_motion='no-preference');errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<html data-theme="night" data-graphics="hd" data-motion="on"><body class="signed-in"><header><div class="workspace-tabs-host" id="tabs"></div></header><main id="root" class="page"><section class="panel section" id="game"></section></main></body></html>')
 page.add_style_tag(content=(root/'cactus-bundle.css').read_text())
 # Offline rendering harness. No navigation, network or real user session.
 page.evaluate("Object.defineProperty(window,'localStorage',{value:{data:new Map(),getItem(k){return this.data.get(k)||null},setItem(k,v){this.data.set(k,v)},removeItem(k){this.data.delete(k)}}})")
 import re
 sources=[]
 for name in ['workspace-browser.mjs','play-engine/tetris.mjs','views/play-tetris.mjs']:
  src=(root/name).read_text();src=re.sub(r'^import .*?;\s*$', '', src, flags=re.M);src=re.sub(r'\bexport (?=(?:const|function|class)\b)', '', src);sources.append(src)
 page.add_script_tag(content='(()=>{const playSound=()=>{};'+ '\n'.join(sources)+";const w=createWorkspaceBrowser({storage:localStorage,label:r=>r==='#home'?'Главная':'Тетрис'});w.start('test');w.restore('#home');w.open('#mini-games?game=tetris');document.querySelector('#tabs').innerHTML=w.markup(s=>s);window.stop=mountTetris(document.querySelector('#game'),{user:{id:'test'},valid:()=>true,record:()=>{},r:n=>Math.floor(Math.random()*n)});})()")
 for theme in ['night','mint','ocean','dusk','glass']:
  page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
  tab=page.locator('.workspace-browser-tab.active'); assert tab.count()==1
  v=tab.evaluate('e=>({a:getComputedStyle(e).animationName,shadow:getComputedStyle(e).boxShadow,r:getComputedStyle(e).borderRadius})');assert v['a']=='hd-finish-silk',v;assert 'inset' not in v['shadow'],v;assert 'linear-gradient' in tab.evaluate('e=>getComputedStyle(e.parentElement).maskImage');assert tab.evaluate('e=>e.getBoundingClientRect().top-e.parentElement.getBoundingClientRect().top')>=11
  page.locator('.workspace-browser-tab:not(.active)').hover();assert page.locator('.workspace-browser-tab:not(.active)').evaluate('e=>getComputedStyle(e).animationName')=='hd-finish-silk'
  page.mouse.move(900,600)
 page.evaluate("document.documentElement.dataset.motion='off'");assert tab.evaluate('e=>getComputedStyle(e).animationName')=='none'
 page.evaluate("document.documentElement.dataset.motion='on'")
 page.locator('[data-t="pause"]').click();page.locator('[data-t="pause"]').click();page.locator('#game').focus();
 field=page.locator('.tetris');before=field.locator('.piece:not(.p0)').count();assert before==4;assert field.locator('.ghost').count()>0
 page.keyboard.press('Space');assert int(page.locator('[data-score]').inner_text())>0;assert field.locator('.piece:not(.p0)').count()>=8
 page.keyboard.press('p');assert page.locator('.tetris-status').inner_text()=='Пауза';page.wait_for_timeout(750);page.keyboard.press('p');assert page.locator('.tetris-status').inner_text()==''
 page.locator('[data-tetris-new]').click();assert page.locator('[data-score]').inner_text()=='0';assert int(page.locator('[data-best]').inner_text())>0
 for width in [1366,390]:
  page.set_viewport_size({'width':width,'height':844});q=lambda name:page.locator('[data-t='+name+']').bounding_box();u=q('rotate');d=q('down');l=q('left');rr=q('right');assert abs(u['x']-d['x'])<1 and abs(l['y']-rr['y'])<1 and abs(d['y']-rr['y'])<1,(u,d,l,rr);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1');
  page.screenshot(path=str(Path(__import__('tempfile').gettempdir()) / ('tetris50-'+str(width)+'.png')))
 assert not errors,errors;page.evaluate('stop()');b.close()
 print('Chromium: 5 themes, HD animation and motion off, tetris hard drop, pause, restart, record, desktop/mobile geometry OK')
