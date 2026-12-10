from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,re
root=Path(__file__).resolve().parents[1]/'public'
def uri(path):
 source=path.read_text();source=re.sub(r"(['\"])(\./[^'\"]+\.mjs)(?:\?[^'\"]+)?\1",lambda m:repr(uri(path.parent/m.group(2))),source)
 return 'data:text/javascript;base64,'+base64.b64encode(source.encode()).decode()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1366,'height':768});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<html data-theme="night" data-graphics="hd" data-motion="on"><body><div id="root" class="panel section"></div></body></html>');page.add_style_tag(content=(root/'cactus-bundle.css').read_text())
 page.evaluate('''async url=>{let store=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}});window.tones=0;const real=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){tones++;return real.call(this)};const {arcade}=await import(url);window.stop=arcade(document.querySelector('#root'),'casino',{esc:String,user:{id:'a'},alive:()=>true});}''',uri(root/'views/play-arcade.mjs'))
 page.locator('[data-pick="0"]').click();page.locator('[data-spin-wheel]').click();page.wait_for_timeout(350);assert page.locator('[data-spin-wheel]').is_disabled();first=page.locator('.casino-disc').evaluate('e=>e.style.transform');page.wait_for_timeout(300);assert first!=page.locator('.casino-disc').evaluate('e=>e.style.transform');page.locator('.landed').wait_for(timeout=6500);idx=int(page.locator('.landed').get_attribute('data-sector'));angle=float(re.search(r'rotate\(([-.\d]+)deg',page.locator('.casino-disc').evaluate('e=>e.style.transform')).group(1));assert abs((angle+idx*36)%360)<.001;assert page.evaluate('tones')>3
 page.screenshot(path='/mnt/data/casino45-wheel.png')
 page.locator('[data-casino=slots]').click();page.locator('[data-spin]').click();page.wait_for_timeout(400);assert page.locator('[data-spin]').is_disabled();before=page.locator('.casino-reel-strip').last.evaluate('e=>e.style.transform');page.wait_for_timeout(400);assert before!=page.locator('.casino-reel-strip').last.evaluate('e=>e.style.transform');page.wait_for_function("!document.querySelector('[data-spin]').disabled",timeout=5000);assert page.locator('.casino-reel-symbol').count()==3
 page.locator('[data-casino=blackjack]').click();page.wait_for_function("!document.querySelector('[data-new]').disabled",timeout=5000);assert page.locator('.casino-card').count()>=4
 if page.locator('[data-stand]').is_enabled():page.locator('[data-stand]').click();page.wait_for_function("!document.querySelector('[data-new]').disabled",timeout=8000)
 assert page.locator('[data-hit]').is_disabled();page.screenshot(path='/mnt/data/casino45-cards.png')
 page.set_viewport_size({'width':390,'height':844});page.locator('[data-casino=roulette]').click();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1');page.screenshot(path='/mnt/data/casino45-mobile.png');page.evaluate("document.documentElement.dataset.motion='off';localStorage.setItem('cactus-play-audio',JSON.stringify({enabled:false,volume:0.5}))");n=page.evaluate('tones');page.locator('[data-spin-wheel]').click();page.locator('.landed').wait_for();assert page.evaluate('tones')==n;page.evaluate('stop()');assert not errors,errors;b.close()
print('Casino: rotating wheel + correct sector, moving reels, blackjack, audio, mute, reduced motion and mobile width OK')
