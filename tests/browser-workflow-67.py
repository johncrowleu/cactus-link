"""Uses a local Worker with SQLite, synthetic identities and actual browser assets."""
import io
import json
import os
from pathlib import Path
import subprocess
from openpyxl import Workbook
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bridge = subprocess.Popen(
    ['node', 'tests/launch-http-fixture.mjs'], cwd=root, stdout=subprocess.PIPE,
    text=True, env={**os.environ, 'CACTUS_PROFILE_GEOMETRY': '1'},
)
try:
    endpoint = json.loads(bridge.stdout.readline())
    origin = endpoint['origin']
    workbook = Workbook()
    workbook.active.append(['Вопрос', 'Ответ 1', 'Ответ 2', 'Правильные ответы'])
    workbook.active.append(['Из Excel', 'Да', 'Нет', 2])
    data = io.BytesIO()
    workbook.save(data)
    large = Workbook()
    large.active.append(['Вопрос', 'Тип', 'Ответ 1', 'Ответ 2', 'Правильные ответы'])
    for index in range(100):
        large.active.append([f'Вопрос {index+1}', 'multi', 'Да', 'Нет', '1,2'])
    large_data = io.BytesIO()
    large.save(large_data)
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=os.environ.get('CACTUS_CHROMIUM', '/usr/bin/chromium'),
            args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
        )
        for width in (1450, 390):
            page = browser.new_page(viewport={'width': width, 'height': 850})
            page.route('**/tests/workflow-67.html', lambda route: route.fulfill(path=root/'tests/workflow-67.html', content_type='text/html'))
            page.route('**/public/**', lambda route: route.continue_(url=route.request.url.replace('/public/', '/')))
            page.route('**/test67.xlsx', lambda route: route.fulfill(body=data.getvalue()))
            page.route('**/large67.xlsx', lambda route: route.fulfill(body=large_data.getvalue()))
            page.route('**/result', lambda route: route.fulfill(status=200, body='OK'))
            with page.expect_request(lambda r:r.url.endswith('/result')) as posted:
                page.goto(origin+'/tests/workflow-67.html')
            result = posted.value.post_data_json
            assert 'error' not in result and result['width']==width, result
            print(f'{width}px: {len(result["result"])} проверок редактора, геометрии и звука')
            page.close()
        for login in ('owner', 'deputy', 'controller', 'driver', 'picker'):
            context = browser.new_context(viewport={'width':1450,'height':900})
            logged = context.request.post(origin+'/api/login', headers={'origin':origin},data={'email':login,'password':endpoint['password']})
            assert logged.ok, logged.status
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda e:errors.append(str(e)))
            page.goto(origin);page.locator('body.signed-in').wait_for()
            links = page.locator('#desktopNav a[href^="#"]').evaluate_all('els=>[...new Set(els.map(e=>e.hash))]')
            assert links
            for width in (1450,390):
                page.set_viewport_size({'width':width,'height':900})
                for link in links:
                    page.evaluate('hash=>location.hash=hash',link)
                    page.wait_for_timeout(160)
                    if page.locator('#root[aria-busy=true]').count():
                        page.locator('#root[aria-busy=true]').wait_for(state='hidden')
                    assert not page.locator('#error').all_inner_texts() or not ''.join(page.locator('#error').all_inner_texts()).strip(), (login,link,page.locator('#error').all_inner_texts())
                    overflow=page.evaluate('document.documentElement.scrollWidth-innerWidth')
                    assert overflow<=1, (login,link,width,overflow)
                print(login,width,len(links),flush=True)
            assert not errors, (login,errors)
            context.close()
        browser.close()
finally:
    bridge.terminate()
