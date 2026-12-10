"""Real Chromium HD frame budget with 4x CPU throttling and production modules."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,os
here=Path(__file__).resolve().parent
ns={'__file__':str(here/'browser-home.py')}
exec((here/'browser-home.py').read_text().split('with sync_playwright() as p:')[0],ns)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':900})
 page.evaluate("""()=>{const values=new Map([['cactus-graphics','hd'],['cactus-motion','on']]);Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}})}""")
 page.set_content(ns['html']);page.evaluate(ns['mock'],{'role':'admin','theme':'night'});page.add_script_tag(content=ns['app'],type='module');page.locator('#smartHome').wait_for();page.wait_for_timeout(800)
 cdp=page.context.new_cdp_session(page);cdp.send('Emulation.setCPUThrottlingRate',{'rate':4})
 metrics=page.evaluate("""async()=>{
 const animations=document.getAnimations().map(a=>({name:a.animationName||'',state:a.playState,frames:a.effect?.getKeyframes?.()||[],timing:a.effect?.getTiming?.()||{}}));
 const hd=animations.filter(a=>a.name.startsWith('hd-'));
 const paint=hd.filter(a=>a.frames.some(f=>['backgroundPosition','background-position','boxShadow','box-shadow','filter','textShadow','text-shadow'].some(k=>Object.hasOwn(f,k)))).map(a=>a.name);
 let frames=[],long=[];const obs=new PerformanceObserver(list=>long.push(...list.getEntries().map(e=>e.duration)));try{obs.observe({type:'longtask',buffered:false})}catch{}
 let last=performance.now(),start=last;await new Promise(resolve=>{function frame(now){frames.push(now-last);last=now;if(now-start<3000)requestAnimationFrame(frame);else resolve()}requestAnimationFrame(frame)});obs.disconnect();frames.shift();frames.sort((a,b)=>a-b);
 return{animations:animations.length,hdAnimations:hd.length,infinite:hd.filter(a=>a.timing.iterations===Infinity).length,paintAnimations:[...new Set(paint)],frames:frames.length,p95:frames[Math.floor(frames.length*.95)]||0,max:Math.max(...frames),longtasks:long,totalBlocking:long.reduce((a,x)=>a+Math.max(0,x-50),0)};}""")
 browser.close()
 assert set(metrics['paintAnimations']) <= {'hd-finish-contour','hd-finish-silk','hd-finish-hover'},metrics
 assert metrics['infinite']<=8,metrics
 assert metrics['frames']>=90,metrics
 assert metrics['p95']<=50,metrics
 assert metrics['totalBlocking']==0,metrics
 print(json.dumps(metrics,ensure_ascii=False,indent=2))
 output=os.environ.get('CACTUS_HD_METRICS')
 if output:Path(output).write_text(json.dumps(metrics,ensure_ascii=False,indent=2)+'\n')
 print('PASS HD performance: bounded contour glow, no moving strips, 4x CPU frame budget',flush=True)
