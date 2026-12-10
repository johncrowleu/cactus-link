"""Isolated DOM/visual startup test. Requires Python Playwright and Chromium.
No live Worker/API, no external requests, no credentials; simulates resource events.
Run: python tools/startup-shell-browser.py [path-to-Chromium]
"""
from pathlib import Path
import re, sys
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]/'public'
html=(root/'index.html').read_text(encoding='utf-8')
# Keep the real boot shell and markup. Replace only external network resources.
html=re.sub(r'<link\b[^>]*>', lambda m: '<link id="link-main-style">' if 'id="link-main-style"' in m[0] else '',html)
html=re.sub(r'<script type="module" id="link-main-app"[^>]*></script>', '<script type="application/json" id="link-main-app"></script>',html)
with sync_playwright() as p:
    opts={'headless':True,'args':['--no-sandbox']}
    if len(sys.argv)>1: opts['executable_path']=sys.argv[1]
    browser=p.chromium.launch(**opts)
    for width in (390,1440):
        for mode in ('css-error','js-error','timeout','app-first','css-first','late-recovery'):
            page=browser.new_page(viewport={'width':width,'height':844})
            page.clock.install()
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content(html,wait_until='domcontentloaded')
            boot=page.locator('#link-boot')
            assert boot.is_visible()
            assert page.locator('header').evaluate('(e)=>getComputedStyle(e).visibility')=='hidden'
            assert page.locator('#link-boot svg').bounding_box()['width']==72
            def css():
                page.add_style_tag(content=(root/'cactus-bundle.css').read_text(encoding='utf-8'))
                page.locator('#link-main-style').dispatch_event('load')
            def app():
                page.locator('#root').evaluate('(e)=>e.innerHTML="<div class=page><h1>Вход в Линк</h1></div>"')
            if mode=='css-error':page.locator('#link-main-style').dispatch_event('error')
            if mode=='js-error':css();page.locator('#link-main-app').dispatch_event('error')
            if mode in ('timeout','late-recovery'):page.clock.fast_forward(16000)
            if mode in ('css-error','js-error','timeout','late-recovery'):
                assert page.get_by_role('button',name='Повторить загрузку').is_visible()
            if mode=='app-first':app();assert boot.is_visible();css()
            if mode=='css-first':css();assert boot.is_visible();app()
            if mode=='late-recovery':app();css()
            if mode in ('app-first','css-first','late-recovery'):
                boot.wait_for(state='detached',timeout=2000)
                assert page.locator('#root .page').is_visible()
            else:
                assert boot.is_visible()
                assert page.locator('header').evaluate('(e)=>getComputedStyle(e).visibility')=='hidden'
                if width==390 and mode=='css-error':page.screenshot(path='/tmp/link40-fallback.png') if sys.platform!='win32' else None
            assert not errors,errors
            print(width,mode,'PASS',flush=True)
            page.close()
    browser.close()
