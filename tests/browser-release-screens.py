"""Authenticated layout and page-error checks against the local Worker and real SQLite."""
from pathlib import Path
from subprocess import PIPE, Popen
import os, json
from playwright.sync_api import sync_playwright

routes = ('home revisionCabinet revisions archive tasks messages notifications payroll timesheet timecalendar '
          'salary payments month-closing accountable vacation summary directory departments library documents '
          'events tests inventory reports analytics integrations profile settings management roles access audit '
          'payroll-summary payroll-staff sessions maintenance diagnostics backups storage help hrarchive my-devices hr '
          'revision-new revisionCabinet/personal revisionCabinet/arb directory?new=1 departments/demo-v24-dept '
          'directory/demo-v24-picker testsAdmin tasks?tab=board tasks?tab=project tasks?tab=flow tasks?tab=template '
          'accounting notifications?category=tasks&state=unread').split()
root = Path(__file__).resolve().parents[1]
fixture = Popen(['node','tests/launch-http-fixture.mjs'],cwd=root,stdout=PIPE,text=True)
failures = []
try:
    cfg = json.loads(fixture.stdout.readline())
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CACTUS_CHROMIUM'),args=['--no-sandbox'])
        page = browser.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
        page.set_default_timeout(30000)
        page.on('pageerror', lambda err: failures.append((page.url,str(err))))
        page.goto(cfg['origin'],wait_until='domcontentloaded')
        page.locator('#passwordLogin').click()
        page.locator('#login [name=email]').fill('owner')
        page.locator('#login [name=password]').fill(cfg['password'])
        page.locator('#login [type=submit]').click()
        page.wait_for_selector('body.signed-in')
        page.evaluate("location.hash='documents/hr-memo'")
        page.locator('#hrCompose').wait_for()
        page.locator('[name=ТЕМА]').fill('Визуальная приёмка')
        page.locator('[name=ТЕКСТ]').fill('Карточка кадрового документа')
        page.locator('#hrCompose button[type=submit]').click()
        page.locator('#openScanner').wait_for()
        case_id=page.url.rsplit('/',1)[-1]
        page.evaluate("location.hash='vacation-register?year=2027&view=days'")
        page.locator('#openVacationRequest').wait_for()
        page.locator('#openVacationRequest').click()
        page.locator('#vacationRequest [name=employeeId]').select_option('demo-v24-picker')
        page.locator('#vacationRequest [name=starts]').fill('2027-03-10')
        page.locator('#vacationRequest [name=ends]').fill('2027-03-16')
        page.locator('#vacationRequest button[type=submit]').click()
        page.locator('#approveVacation').wait_for()
        page.locator('#approveVacation').click()
        page.locator('.vac-cell.approved').first.wait_for()
        assert page.locator('.vac-cell.approved').count()==7
        routes += ['paperwork','paperwork/'+case_id,'documents/hr-vacation','vacation-register?year=2027','vacation-register?year=2027&view=days','document-templates','document-templates/hr-vacation']
        visual_routes={'payroll','payroll-summary','payroll-staff','tasks','paperwork','paperwork/'+case_id,'documents/hr-vacation','vacation-register?year=2027','vacation-register?year=2027&view=days','document-templates','document-templates/hr-vacation'}
        for width in (375,768,1024,1440):
            page.set_viewport_size({'width':width,'height':900})
            for theme in ('night','mint','ocean','dusk','glass'):
                page.evaluate("location.hash='settings'")
                page.locator('#theme').select_option(theme)
                page.wait_for_function('v=>document.documentElement.dataset.theme===v',arg=theme)
                for route in routes:
                    page.evaluate("""async route=>{
                      const old=document.querySelector('#root').firstElementChild,deadline=performance.now()+8000;
                      location.hash=route;
                      while(old?.isConnected||document.querySelector('#root').getAttribute('aria-busy')==='true'){
                        if(performance.now()>deadline)throw Error('Не завершён переход к '+route);
                        await new Promise(r=>setTimeout(r,12));
                      }
                    }""",route)
                    issue=page.evaluate("""()=>{const err=document.querySelector('#error')?.textContent.trim();
                      if(err)return err;
                      if(!document.querySelector('#root h1,#root h2'))return 'Нет заголовка';
                      if(document.documentElement.scrollWidth>innerWidth+1)return 'Ширина '+document.documentElement.scrollWidth;
                      return null;}""")
                    if page.locator('html').get_attribute('data-theme')!=theme:failures.append((width,theme,route,'Тема изменилась'))
                    if issue:failures.append((width,theme,route,issue))
                    if route in visual_routes:
                      page.evaluate('scrollTo(0,0)')
                      safe=''.join(ch if ch.isalnum() else '-' for ch in route)
                      page.screenshot(path=f'/tmp/cactus36-{safe}-{theme}-{width}.png',full_page=True,animations='disabled')
                print(width,theme,len(routes),'screens',flush=True)
        browser.close()
finally:
    fixture.terminate()
    fixture.wait(timeout=8)
if failures:raise AssertionError(failures)
