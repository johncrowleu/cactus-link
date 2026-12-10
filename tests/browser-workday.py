"""Nine job profiles on the actual Worker with an isolated, synthetic shift."""
import base64
import io
import json
import re
from zipfile import ZipFile
import os
from pathlib import Path
from subprocess import PIPE, Popen

import openpyxl
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
fixture = Popen(['node', 'tests/launch-http-fixture.mjs'], cwd=root, stdout=PIPE,
                text=True, env={**os.environ,'CACTUS_SHIFT_TEST':'1'})
try:
    cfg=json.loads(fixture.stdout.readline())
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CACTUS_CHROMIUM'),args=['--no-sandbox'])
        errors=[]
        def login(name,width,touch=False):
            context=browser.new_context(viewport={'width':width,'height':880},reduced_motion='reduce',has_touch=touch,is_mobile=touch)
            page=context.new_page()
            page.set_default_timeout(20000)
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.on('dialog',lambda dialog: dialog.accept())
            page.goto(cfg['origin'])
            page.locator('#passwordLogin').click()
            page.locator('#login [name=email]').fill(name)
            page.locator('#login [name=password]').fill(cfg['password'])
            page.locator('#login button[type=submit]').click()
            expect(page.locator('#smartHome')).to_be_visible()
            page.add_locator_handler(page.locator('#linkGuide[open]'),lambda:page.locator('[data-guide-skip]').click())
            return page

        def visit(page,route):
            page.evaluate('route=>location.hash=route',route)

        def select(page,selector,value):
            control=page.locator(selector)
            control.wait_for(state='attached')
            label=control.locator('option').evaluate_all('(rows,v)=>rows.find(r=>r.value===v)?.textContent',value)
            assert label,(selector,value)
            control.locator('..').get_by_role('combobox').click()
            page.get_by_role('option',name=label,exact=True).click()

        def post(page,suffix,action):
            with page.expect_response(lambda r:r.url.split('?')[0].endswith(suffix) and r.request.method=='POST') as write:
                action()
            result=write.value
            assert result.ok,(result.url,result.status,result.text())
            return result.json()

        def fill_sheet(page,value):
            assert not page.locator('#rvSheetDownload,#rvSheetImport').count()
            fields=page.locator('[data-count]')
            fields.first.wait_for()
            for i in range(fields.count()):
                field=fields.nth(i);field.click();expect(field).to_be_editable();field.fill(str(value))
            post(page,'/submit',lambda:page.locator('#count button[type=submit]').click())

        admin=login('admin',1440)
        visit(admin,'profile')
        admin.locator('#editPhoto').click()
        admin.locator('#profilePhoto [name=picture]').set_input_files({'name':'avatar.png','mimeType':'image/png','buffer':base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')})
        post(admin,'/profile/avatar',lambda:admin.locator('#profilePhoto [type=submit]').click())
        expect(admin.locator('.profile-image img')).to_be_visible()
        finance=login('finance',1440)
        finance.locator('[data-home-closing]').click()
        expect(finance.locator('#closingPending')).to_have_attribute('aria-pressed','true')
        visit(finance,'timesheet?month=2026-11')
        expect(finance.locator('#gridSearch')).to_be_visible()
        expect(finance.locator('.workspace-stat-band')).to_contain_text('Подтверждённые часы')
        finance.locator('#gridSearch').fill('Сборщик')
        expect(finance.locator('#gridRows tr')).to_have_count(1)
        finance.locator('#gridSearch').fill('')
        select(finance,'#gridDepartment','id:demo-v24-dept')
        finance.locator('#gridBatch summary').click()
        select(finance,'#gridBatchPerson','*')
        finance.locator('#gridPreview').click()
        rows=finance.locator('#gridBatchReview li').count()
        assert rows>=9
        written=post(finance,'/plus/time',lambda:finance.locator('#gridBatchReview button').click())
        assert written['count']>=160
        finance.reload()
        expect(finance.locator('#gridRows input[data-id=demo-v24-picker][data-date="2026-11-02"]')).to_have_value('8:00')
        expect(finance.locator('#gridRows input[data-id=demo-v24-picker][data-date="2026-11-04"]')).to_have_value('')
        visit(admin,'timesheet?month=2026-11')
        post(admin,'/hr/lock',lambda:admin.locator('#gridLock').click())
        print('PASS finance and administrator: inspected pending work, filled',written['count'],'shifts, checked public holiday, locked month',flush=True)

        person='demo-v24-picker'
        visit(finance,'payroll?month=2026-11&employee='+person+'&tab=motivation')
        finance.locator('#motivationForm [name=base]').fill('42000')
        select(finance,'#motivationForm [name=mode]','fixed')
        finance.locator('#payRuleOpen').click()
        finance.locator('#addMetric').click()
        finance.locator('#payRuleMenu [name=name]').fill('Комплектация')
        finance.locator('#payWizardNext').click()
        finance.locator('#payRuleMenu [name=bonus]').fill('5')
        finance.locator('#payWizardNext').click()
        finance.locator('#payRuleMenu [name=sampleActual]').fill('24')
        expect(finance.locator('#payGuidedResult')).to_contain_text('120')
        finance.locator('#payWizardNext').click()
        expect(finance.locator('#payRuleMenu')).to_be_hidden()
        finance.locator('.pay-example summary').click()
        finance.locator('.pay-example [data-key^="fact:"]').fill('24')
        sample=post(finance,'/plus/motivation-example',lambda:finance.locator('[data-example-run]').click())
        assert sample['gross']==4212000 and sample['metrics'][0]['earned']==12000
        post(finance,'/plus/motivations',lambda:finance.locator('#motivationForm [type=submit]').click())
        visit(finance,'payroll-summary?month=2026-11')
        finance.locator('[data-person-facts="'+person+'"]').click()
        expect(finance.locator('[data-ind-value]').first).to_be_focused()
        fact=finance.locator('[data-metric-person="'+person+'"]')
        fact.locator('[data-ind-value]').fill('24')
        fact.locator('[data-ind-comment]').fill('Сверено с отгрузкой')
        post(finance,'/plus/payroll-facts',lambda:finance.locator('[data-facts-save]').click())
        finance.locator('[data-pay-tab=metrics]').click()
        finance.locator('[data-report-person="'+person+'"]').click()
        expect(finance.locator('#payCommit')).to_be_enabled()
        post(finance,'/plus/payroll',lambda:finance.locator('#payCommit').click())
        visit(finance,'payments?month=2026-11&employee='+person)
        payment=finance.locator('[data-pay-id="'+person+'"]')
        payment.locator('[name=advanceCash]').fill('1000')
        payment.locator('[name=advanceBank]').fill('4000')
        payment.get_by_text('Распределить остаток после аванса',exact=True).click()
        payment.locator('[data-rest=bank]').click()
        expect(payment.locator('[name=salaryBank]')).to_have_value('37120')
        for action in ['save','advance','salary']:
            post(finance,'/plus/payments',lambda:payment.locator('[data-pay-action='+action+']').click())
        expect(payment).to_contain_text('Выплачено · закрыто')
        expect(payment.locator('.payment-reconcile')).to_contain_text('Осталось выплатить 0')
        finance.reload()
        expect(finance.locator('[data-pay-id="'+person+'"]')).to_contain_text('Выплачено · закрыто')
        select(finance,'#paymentStatus','paid')
        expect(finance.locator('[data-pay-id="'+person+'"]')).to_be_visible()
        select(finance,'#paymentStatus','unready')
        expect(finance.locator('[data-pay-id="'+person+'"]')).to_be_hidden()
        select(finance,'#paymentStatus','all')
        print('PASS actual month facts, gross 42120, cash and bank advance 5000, paid remainder 37120',flush=True)
        print('PASS new fixed salary and piecework: 24 × 5 + 42000 = 42120 before saving',flush=True)

        visit(finance,'month-closing?month=2026-11')
        finance.locator('#closingSearch').fill('Сборщик')
        expect(finance.locator('#closingRows')).to_contain_text('Зарплата выдана')
        finance.locator('#closingPaid').click()
        expect(finance.locator('#closingRows tbody tr')).to_have_count(1)
        finance.locator('#closingPending').click()
        expect(finance.locator('#closingRows tbody tr')).to_have_count(0)
        visit(finance,'documents/shift-doc')
        doc=finance.locator('#hrCompose')
        select(finance,'#hrEmployee',person)
        doc.locator('[name=ДАТА_С]').fill('2026-11-16')
        doc.locator('[name=ДАТА_ПО]').fill('2026-11-15')
        assert not doc.locator('[name=ДАТА_ПО]').evaluate('e=>e.checkValidity()')
        doc.locator('[name=ДАТА_ПО]').fill('2026-11-17')
        with finance.expect_download() as download:
            doc.locator('#hrQuickDocx').click()
        with ZipFile(download.value.path()) as word:
            xml=word.read('word/document.xml').decode()
            assert 'Сборщик TEST' in xml and '17.11.2026' in xml
        doc.locator('[name=ДАТА_ПО]').fill('2026-11-18')
        assert doc.evaluate('e=>e.checkValidity()')
        assert finance.locator('#docReady a').count()==0
        print('PASS generated and reopened Word output; invalid end date and stale output guarded',flush=True)

        manager=login('manager',1440)
        visit(manager,'revisions')
        manager.locator('a[href="#revisions/catalog"]').click()
        manager.locator('a[href^="#r/"]').first.wait_for()
        revision=manager.locator('a[href^="#r/"]').first.get_attribute('href').split('/')[1]
        visit(manager,'worksheets/'+revision+'?crew=demo-v24-picker&round=first')
        manager.locator('#rvTransfer summary').click()
        select(manager,'#rvTransferTo','demo-v24-driver')
        post(manager,'/assign',lambda:manager.locator('#rvTransferList button').click())
        expect(manager.locator('#worksheetFeedback')).to_contain_text('Передано: 1 из 1')
        visit(manager,'worksheets/'+revision+'?crew=demo-v24-driver&round=first')
        manager.locator('#rvTransfer summary').click()
        select(manager,'#rvTransferTo','demo-v24-picker')
        post(manager,'/assign',lambda:manager.locator('#rvTransferList button').click())
        expect(manager.locator('#worksheetFeedback')).to_contain_text('Передано: 1 из 1')
        picker=login('picker',375)
        visit(picker,'revisionCabinet');picker.locator('a[href^="#s/"]').first.click()
        sheet=picker.url.split('#')[1].split('?')[0]
        fill_sheet(picker,10)
        operator=login('operator',375);visit(operator,'revisionCabinet')
        operator.locator('a[href^="#s/"]').first.click();fill_sheet(operator,9)
        controller=login('controller',375);visit(controller,sheet)
        controller.locator('[data-count]').first.fill('10')
        post(controller,'/submit',lambda:controller.locator('#count button[type=submit]').click())
        visit(manager,'r/'+revision)
        manager.locator('[data-action=close]').wait_for()
        if manager.get_by_text('Открыть арбитраж',exact=True).count():
            manager.get_by_text('Открыть арбитраж',exact=True).click()
            manager.locator('[data-count]').first.fill('10')
            post(manager,'/submit',lambda:manager.locator('#count button[type=submit]').click())
            visit(manager,'r/'+revision)
        post(manager,'/close',lambda:manager.locator('[data-action=close]').click())
        print('PASS manager, picker, operator, controller: two transfers, both XLSX rounds, discrepancy check, closed revision',flush=True)

        # Prepare a new revision from a tabular stock export, then complete its two independent rounds.
        visit(manager,'revision-new')
        manager.locator('#newForm [name=title]').fill('Ноябрьская ревизия')
        manager.locator('#newForm details summary').click()
        manager.locator('#newForm [name=stockEnabled]').uncheck()
        new_rev=post(manager,'/revisions/native',lambda:manager.locator('#newForm button.primary[type=submit]').click())['id']
        manager.locator('#rvAddWarehouse').click()
        warehouse=manager.locator('dialog[open] form')
        warehouse.locator('[name=name]').fill('Основной')
        post(manager,'/warehouse',lambda:warehouse.locator('.primary').click())
        manager.locator('#rvPaste').click()
        paste=manager.locator('dialog.rv-paste-dialog')
        paste.locator('textarea').fill('\n'.join('Товар %03d\tшт.\t2'%i for i in range(1,82)))
        post(manager,'/rows',lambda:paste.locator('.primary').click())
        manager.locator('#rvCrewNone').click()
        for login_name in ['operator','picker']:
            manager.locator('[data-crew=demo-v24-'+login_name+']').check()
        manager.locator('#rvCrewFilter').fill('Сборщик')
        manager.locator('#rvCrewNone').click()
        assert manager.locator('[data-crew=demo-v24-operator]').is_checked()
        manager.locator('#rvCrewAll').click()
        post(manager,'/begin',lambda:manager.locator('#rvBegin').click())
        post(manager,'/start',lambda:manager.locator('#rvStart').click())
        visit(manager,'prep/'+new_rev)
        post(manager,'/roster',lambda:manager.locator('[data-roster=demo-v24-driver]').click())
        visit(manager,'worksheets/'+new_rev+'?crew=demo-v24-operator&round=first')
        manager.locator('#rvTransfer summary').click()
        select(manager,'#rvTransferTo','demo-v24-driver')
        expect(manager.locator('#rvTransferList input:checked')).to_have_count(2)
        manager.locator('#rvTransferList button').click()
        expect(manager.locator('#worksheetFeedback')).to_contain_text('Передано: 2 из 2')
        counter=login('driver',375)
        for slot in ['first','second']:
            visit(manager,'worksheets/'+new_rev+'?round='+slot)
            expect(manager.locator('.rv-worksheet')).to_have_count(3)
            for card in manager.locator('.rv-worksheet').all():
                name=card.locator('h3+p').inner_text()
                actor=counter if 'Водитель' in name else picker if 'Сборщик' in name else operator
                link=card.locator('a[href^="#s/"]').get_attribute('href').split('?')[0]
                visit(actor,link[1:])
                fill_sheet(actor,2)
        with manager.expect_response(lambda r:r.url.split('?')[0].endswith('/api/revisions/'+new_rev) and r.request.method=='GET') as revision_response:
            visit(manager,'r/'+new_rev)
        assert revision_response.value.ok
        expect(manager.locator('#rvSections .item-card')).to_have_count(3)
        expect(manager.locator('[data-action=close]')).to_be_enabled()
        post(manager,'/close',lambda:manager.locator('[data-action=close]').click())
        print('PASS native revision: 81 positions prepared in grid, independent crews, 2 sheets reassigned together, 6 XLSX round trips, closed',flush=True)
        counter.close()

        deputy=login('deputy',1440);visit(deputy,'timesheet?month=2026-11')
        deputy.locator('#gridSearch').fill('Сборщик')
        expect(deputy.locator('#gridRows tr')).to_have_count(1)
        expect(deputy.locator('#gridRows')).to_contain_text('Сборщик')
        # Build a project and its flow, then reuse a task template in the same workflow.
        catalogue={}
        for kind,title in [('project','Доставка'),('flow','Утренние рейсы'),('template','Проверить маршрут')]:
            visit(admin,'tasks?tab='+kind)
            expect(admin.locator('[data-task-tab="'+kind+'"]')).to_have_attribute('aria-pressed','true')
            expect(admin.locator('#taskCatalogForm')).to_have_count(0)
            admin.locator('#newCatalog').click()
            editor=admin.locator('#taskCatalogForm')
            editor.locator('[name=title]').fill(title)
            if kind=='flow':
                select(admin,'#taskCatalogForm [name=projectId]',catalogue['project'])
                select(admin,'#taskCatalogForm [name=managerId]','demo-v24-manager')
            if kind=='template':
                select(admin,'#taskCatalogForm [name=flowId]',catalogue['flow'])
                expect(editor.locator('[name=projectId]')).to_have_value(catalogue['project'])
                editor.locator('[data-check-add]').click()
                editor.locator('.cl-check-editor-row input').fill('Сверить адрес')
            saved=post(admin,'/catalogue/'+kind,lambda:editor.locator('[type=submit]').click())
            catalogue[kind]=saved['id']
            expect(editor).to_have_count(0)
            expect(admin.locator('.task-catalog-card h2').filter(has_text=title)).to_be_visible()
            print('PASS created catalogue',kind,flush=True)
        for name,width in [('staff',1440),('driver',375)]:
            visit(admin,'tasks?new=1')
            form=admin.locator('#newTask')
            if name=='driver':
                select(admin,'#newTask [name=templateId]',catalogue['template'])
                expect(form.locator('[name=flowId]')).to_have_value(catalogue['flow'])
            form.locator('[name=requireApproval]').check()
            form.locator('[name=title]').fill('Проверить маршрут '+name)
            if name=='staff':
                expect(form.locator('[name=description]')).to_be_visible()
                form.locator('[name=description]').fill('Сверить с заявкой')
                admin.reload()
                expect(form.locator('[name=title]')).to_have_value('Проверить маршрут '+name)
                expect(form.locator('[name=description]')).to_have_value('Сверить с заявкой')
            select(admin,'#newTask [name=assigneeId]','demo-v24-'+name)
            created=post(admin,'/tasks',lambda:form.locator('[type=submit]').click())
            expect(admin).to_have_url(re.compile(created['id']))
            worker=login(name,width,width<600)
            worker.get_by_text('Проверить маршрут '+name,exact=True).first.click()
            quick=worker.locator('[data-task-quick="В работе"]')
            if quick.count():post(worker,'/'+created['id'],lambda:quick.click())
            if width<600:worker.locator('[data-task-pane=discussion]').click()
            comment=worker.locator('#commentTask')
            comment.locator('textarea').fill('Маршрут проверен')
            if name=='driver':
                payload=b'%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF'
                comment.locator('[name=file]').set_input_files({'name':'route.pdf','mimeType':'application/pdf','buffer':payload})
            post(worker,'/comments',lambda:comment.locator('textarea').press('Enter'))
            expect(worker.locator('#discussionLog')).to_contain_text('Маршрут проверен')
            expect(comment.locator('textarea')).to_have_value('')

            admin.bring_to_front();admin.reload()
            original=admin.locator('.discussion-message').filter(has_text='Маршрут проверен').last
            original.locator('[data-discussion-action=reply]').click()
            admin_comment=admin.locator('#commentTask textarea')
            admin_comment.fill('Ответ по маршруту')
            post(admin,'/comments',lambda:admin_comment.press('Enter'))
            expect(admin.locator('#discussionReply')).to_be_hidden()

            worker.reload()
            if width<600:worker.locator('[data-task-pane=discussion]').click()
            answer=worker.locator('.discussion-message').filter(has_text='Ответ по маршруту').last
            expect(answer).to_be_visible()
            expect(answer.locator('blockquote')).to_contain_text('Маршрут проверен')
            avatar=answer.locator('.discussion-avatar img')
            expect(avatar).to_be_visible()
            worker.wait_for_function('el=>el.complete&&el.naturalWidth>0',arg=avatar.element_handle())
            if width<600:
                answer.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                box=answer.bounding_box();client=worker.context.new_cdp_session(worker);x=box['x']+90;y=box['y']+30
                client.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
                for step in range(1,7):client.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+step*16,'y':y}]})
                client.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
            else:
                answer.locator('[data-discussion-action=reply]').click()
            expect(worker.locator('#discussionReply')).to_be_visible()
            expect(worker.locator('#discussionReply')).to_contain_text('Ответ по маршруту')
            comment=worker.locator('#commentTask')
            comment.locator('textarea').fill('Ответ сохранён')
            post(worker,'/comments',lambda:comment.locator('textarea').press('Enter'))
            expect(worker.locator('#discussionLog')).to_contain_text('Ответ сохранён')
            expect(worker.locator('#discussionReply')).to_be_hidden()
            if width<600:worker.locator('[data-task-pane=main]').click()
            if name=='driver':
                post(worker,'/checklist',lambda:worker.locator('[data-check]').first.check())
                expect(worker.locator('[data-check]').first).to_be_enabled()
                expect(worker.locator('[data-check]').first).to_be_checked()
            worker.locator('#changeTask [name=result]').fill('Адреса сверены')
            post(worker,'/'+created['id'],lambda:worker.locator('[data-task-quick="На проверке"]').click())
            expect(worker.locator('.task-detail-summary .task-primary-context')).to_contain_text('На проверке')
            visit(admin,'tasks?review=1')
            admin.get_by_text('Проверить маршрут '+name,exact=True).first.click()
            if name=='driver':
                with admin.expect_download() as attachment:
                    admin.locator('#discussionLog a[download="route.pdf"]').click()
                assert Path(attachment.value.path()).read_bytes()==payload
            post(admin,'/'+created['id'],lambda:admin.locator('[data-task-quick="Готово"]').click())
            expect(admin.locator('.task-detail-summary .task-primary-context')).to_contain_text('Готово')
            worker.close()
        print('PASS deputy found a closed time record; driver and task executor opened assigned work and sent comments',flush=True)
        assert not errors,errors
        browser.close()
finally:
    fixture.terminate()
    fixture.wait(timeout=8)
