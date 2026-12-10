"""Offline sidebar test: actual entry and rebuilt CSS, simulated API."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import json, mimetypes, os
root=Path(__file__).resolve().parents[1]/'public'
user={'id':'owner','name':'Владелец','role':'admin','owner':True,'rootOwner':True,'canChat':True,'canTasks':True,'canTransport':True,'canDirectory':True,'canDocs':True,'theme':'night'}
import base64, re, posixpath
from functools import lru_cache
@lru_cache(None)
def code(name):
    s=(root/name).read_text()
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>')
html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+(root/'cactus-bundle.css').read_text()+'</style>',html)
html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
mock=r'''user=>{window.fetch=async(path)=>{path=String(path).split('?')[0];if(path.includes('warehouse-space.html'))return new Response('<html><body>SPACE</body></html>');let d=['/api/bootstrap','/api/me'].includes(path)?{user,profile:{},notifications:{items:[],unread:0},quizzes:{assigned:[]},onboarding:{status:'completed'}}:{events:[],cursor:0,unread:0,chatUnread:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};location.hash='warehouse-space';}'''
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1500,'height':1000},reduced_motion='reduce',service_workers='block');page.set_default_timeout(6000)
    page.set_content(html);page.evaluate(mock,user);page.add_script_tag(content=code('app.mjs'),type='module'); page.locator('#desktopNav a[href="#warehouse-space"]').wait_for()
    for theme in ['night','mint','ocean','dusk','glass']:
        page.evaluate('t=>document.documentElement.dataset.theme=t',theme)
        for width in [200,260,340]:
            page.evaluate('w=>document.documentElement.style.setProperty("--desktop-nav-width",w+"px")',width)
            result=page.evaluate('''()=>{const q=s=>[...document.querySelectorAll(s)].filter(e=>e.getBoundingClientRect().height>0);const top=q('#desktopNav .workspace-tabs>.btn,#desktopNav details.compact-nav-group>summary');const sub=q('#desktopNav .compact-nav-links>.btn');const metrics=e=>{let s=getComputedStyle(e),i=e.querySelector('.nav-icon'),l=e.querySelector('span:not(.nav-icon):not(.chat-nav-badge)'),r=i.getBoundingClientRect();return {size:s.fontSize,weight:s.fontWeight,align:s.textAlign,icon:[r.width,r.height],x:l.getBoundingClientRect().x,h:e.getBoundingClientRect().height,overflow:e.scrollWidth>e.clientWidth+1}};return {top:top.map(metrics),sub:sub.map(metrics)}}''')
            for row in result['top']+result['sub']:
                assert row['size']=='11.5px' and row['weight']=='600' and row['align']=='left' and row['icon']==[18,18] and not row['overflow'],(theme,width,row)
            assert max(x['x'] for x in result['top'])-min(x['x'] for x in result['top'])<1,result
            assert all(x['h']>=40 for x in result['top']+result['sub']),result
    page.locator('#desktopNavToggle').click();page.locator('#desktopNav summary:has-text("Склад")').hover();page.locator('#compactNavFlyout a[href="#warehouse-space"]').wait_for();assert page.locator('#compactNavFlyout a[href="#warehouse-space"] svg').count()==1
    print('PASS: actual app sidebar, 5 themes, 3 widths, warehouse link and compact flyout')
    browser.close()
