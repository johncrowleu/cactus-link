from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
 def do_GET(self):
  if self.path=='/harness':
   self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.end_headers();self.wfile.write(b'<html data-theme="night"><head><link rel="stylesheet" href="/cactus-bundle.css"></head><body><main id="root"></main></body></html>');return
  super().do_GET()
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root/'public')));Thread(target=s.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1366,'height':768});errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.goto(f'http://127.0.0.1:{s.server_port}/harness')
  page.evaluate('''async()=>{const {cactusPlayView}=await import('/views/cactus-play.mjs');const staff=[{id:'a',name:'Игрок',department:'Склад'},{id:'b',name:'Коллега',department:'Склад'}];window.ctx={api:async()=>({settings:{enabled:true,casino:true},staff,matches:[],leaders:[]}),layout:html=>document.getElementById('root').innerHTML=html,esc:s=>String(s??'').replace(/[&<>"']/g,'_'),alive:()=>true,error:e=>{throw e},user:{id:'a'}};await cactusPlayView(ctx)}''')
  for game in ['chess','checkers','tic','sea']:
   page.locator('[data-play-kind='+game+']').click();page.locator('#playBotDifficulty').select_option('hard');page.locator('#playBotStart').click();page.get_by_text('Твой ход',exact=True).wait_for();
   if game=='chess':
    page.locator('[data-square="52"]').click();page.locator('[data-square="36"]').click()
   elif game=='checkers':
    page.locator('[data-square="40"]').click();page.locator('[data-square="33"]').click()
   else:page.locator('[data-cell]:not(:disabled)').first.click()
   page.get_by_text('Твой ход',exact=True).wait_for(timeout=10000);page.locator('[data-bot-back]').click()
  page.locator('[data-play-kind=typing]').click();page.locator('#playSoloStart').click();box=page.locator('[data-typing-input]');page.wait_for_function("!document.querySelector('[data-typing-input]').disabled");target=page.locator('[data-prompt]').inner_text();box.click();page.keyboard.insert_text('x');page.keyboard.press('Backspace');
  for c in target:page.keyboard.insert_text(c)
  assert box.is_disabled();assert page.locator('[data-errors]').inner_text()=='1';assert float(page.locator('[data-accuracy]').inner_text().strip('%'))<100;assert 'завершён' in page.locator('[data-typing-status]').inner_text();page.locator('[data-typing-new]').click();page.wait_for_function("!document.querySelector('[data-typing-input]').disabled");assert page.locator('[data-prompt]').inner_text()!=target
  page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1');assert not errors,errors;b.close()
 print('Browser: four bots, worker replies, typing with correction, new text, mobile width OK')
finally:s.shutdown()
