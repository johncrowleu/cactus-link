"""Chromium UI with intercepted synthetic transport, not real ISP connectivity."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import json,math,os,re
root=Path(__file__).resolve().parents[1]/'public'
html=(root/'network-test.html').read_text()
datasets=json.loads(re.search(r'const datasets=(\[.*?\]), \$',html).group(1))
css_blocks=math.ceil(next(x for x in datasets if x['id']=='css')['size']/8192)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
    for mode in ('normal','whole-fails','retry','corrupt','parallel-css'):
        page=browser.new_page(viewport={'width':390,'height':844},service_workers='block')
        counts={}; errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def route(r):
            path=urlsplit(r.request.url).path
            if path=='/network-test.html':return r.fulfill(status=200,content_type='text/html',body=html)
            if not path.startswith('/net-probe-42/'):return r.fulfill(status=404,body='')
            f=root/path.lstrip('/');counts[path]=counts.get(path,0)+1
            if mode=='whole-fails' and f.name=='whole.bin':return r.fulfill(status=503,body='')
            if mode=='retry' and f.name=='0.bin' and counts[path]==1:return r.fulfill(status=503,body='')
            b=f.read_bytes()
            if mode=='corrupt' and f.name=='0.bin':b=bytes([b[0]^1])+b[1:]
            return r.fulfill(status=200,content_type='application/octet-stream',body=b)
        page.route('https://probe.invalid/**',route)
        page.goto('https://probe.invalid/network-test.html',wait_until='domcontentloaded',timeout=8000)
        if mode=='parallel-css':page.select_option('#dataset','css');page.select_option('#parallel','4')
        page.click('#start');page.wait_for_function("!document.querySelector('#start').disabled",timeout=10000)
        report=page.locator('#report').inner_text()
        assert not errors,errors
        if mode=='corrupt':assert 'Блоками: ОШИБКА · SHA-256' in report,report
        else:assert 'Блоками: OK' in report,report
        if mode=='whole-fails':assert 'Целиком: ОШИБКА' in report,report
        else:assert 'Целиком: OK' in report,report
        if mode=='retry':assert 'повторов 1' in report,report
        if mode=='parallel-css':assert f'{css_blocks} блоков' in report,report
        print(mode,'PASS',flush=True);page.close()
    browser.close()
