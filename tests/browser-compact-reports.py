"""Browser smoke for payroll views using synthetic responses, no real cloud data.
CACTUS_CHROMIUM=/usr/bin/chromium python tests/browser-payroll.py
"""
from pathlib import Path
import re, base64, posixpath, os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
def code(name):
    s=(root/name).read_text()
    return re.sub(r"(from\s*)'((?:\./|\.\./)[^'?]+)(?:\?[^']*)?'",lambda m:m[1]+"'data:text/javascript;base64,"+base64.b64encode(code(posixpath.normpath(posixpath.join(posixpath.dirname(name),m[2]))).encode()).decode()+"'",s)
html=(root/'index.html').read_text().replace(' data-link-boot>','>')
html=re.sub(r'<link[^>]*rel="stylesheet"[^>]*>',lambda m:'<style>'+ (root/urlsplit(re.search(r'href="([^"]+)"',m[0])[1]).path.lstrip('/')).read_text()+'</style>' if re.search(r'href="(/[^\"]+)"',m[0]) else '',html)
html=re.sub(r'<script\b[^>]*\bid="link-main-app"[^>]*></script>','',html)
mock=r'''()=>{const user={id:'owner',name:'Owner',role:'admin',owner:true,rootOwner:true,canDirectory:true,canTasks:true,canChat:true,theme:'glass'};window.calls=[];window.confirm=()=>true;window.fetch=async(path,opts)=>{const route=String(path).replace(/^\/api/,'').split('?')[0],v=opts?.method==='POST'?JSON.parse(opts.body):null;let d={};if(route==='/me')d={user};else if(route==='/bootstrap')d={user,notifications:{items:[],unread:0},quizzes:{assigned:[]},profile:{},onboarding:{version:1,status:'completed'}};else if(route==='/hr')d={month:'2026-11',employees:[{id:'a',name:'Анна',department:'Склад'}]};else if(route==='/revisions/archive')d={current:[]};else if(route==='/revisions')d=[];else if(route==='/plus/reports'){calls.push(v);d={type:v.type,fields:v.fields,rows:[]};}else if(route==='/push/feed')d={events:[],cursor:0};return new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}})};location.hash='reports';}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [375,1440]:
  page=browser.new_page(viewport={'width':width,'height':850},reduced_motion='reduce');page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda err:errors.append(str(err)));page.set_content(html);page.evaluate(mock);page.add_script_tag(content=code('app.mjs'),type='module');page.wait_for_selector('#reportBuild',state='attached');page.evaluate("document.documentElement.removeAttribute('data-link-boot');document.getElementById('link-boot')?.remove()");page.locator('#reportBuild').wait_for();assert not page.locator('#reportFields').is_visible();page.locator('#reportBuild button[type=submit]').click();page.wait_for_function('calls.length===1');assert page.evaluate('calls[0].fields.length')==5;page.locator('.report-custom-fields summary').click();page.locator('#reportFields input').first.uncheck();page.locator('#reportBuild button[type=submit]').click();page.wait_for_function('calls.length===2');assert page.evaluate('calls[1].fields.length')==4;page.locator('#reportOutput .compact-actions summary').click();assert page.locator('#reportCSV').is_visible() and page.locator('#reportPrint').is_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert not errors,errors;print('PASS compact reports',width,flush=True);page.close()
 browser.close()
