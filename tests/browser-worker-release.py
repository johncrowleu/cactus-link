"""Browser and actual Worker via the loopback SQLite fixture. No remote accounts."""
import io
import json
import os
from pathlib import Path
from subprocess import PIPE, Popen

import openpyxl
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
fixture = Popen(["node", "tests/launch-http-fixture.mjs"], cwd=root, stdout=PIPE, text=True)
try:
    config = json.loads(fixture.stdout.readline())
    origin = config["origin"]
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CACTUS_CHROMIUM"), args=["--no-sandbox"])
        def sign_in(name, width):
            page = browser.new_page(viewport={"width": width, "height": 850}, reduced_motion="reduce")
            page.set_default_timeout(12000)
            page.goto(origin, wait_until="domcontentloaded")
            page.locator('#passwordLogin').click()
            page.locator('#login [name=email]').fill(name)
            page.locator('#login [name=password]').fill(config["password"])
            page.locator('#login [type=submit]').click()
            page.wait_for_selector("body.signed-in")
            return page

        owner = sign_in("owner", 1440)
        owner.evaluate("location.hash='timesheet'")
        cell = owner.locator('#gridRows input:not(:disabled):not([readonly])').first
        cell.wait_for()
        date = cell.get_attribute('data-date')
        with owner.expect_response(lambda r: '/api/plus/time' in r.url and r.request.method=='POST') as write:
            cell.fill('7:30')
            cell.press('Enter')
        assert write.value.ok
        assert owner.evaluate("document.activeElement.dataset.date") != date
        owner.reload(wait_until="domcontentloaded")
        assert owner.locator('#gridRows input:not(:disabled):not([readonly])').first.input_value() in ['7:30','7,5','7.5']
        print("PASS owner: timesheet save, Enter right, persisted after reload", flush=True)

        picker = sign_in("picker", 375)
        picker.evaluate("location.hash='revisionCabinet'")
        picker.locator('a[href^="#s/"]').first.click()
        fields=picker.locator('[data-count]')
        fields.first.wait_for()
        assert not picker.locator('#rvSheetDownload,#rvSheetImport').count()
        with picker.expect_response(lambda r:'/draft' in r.url and r.request.method=='POST') as draft:
            for i in range(fields.count()):
                field=fields.nth(i);field.click();assert field.is_editable();field.fill('10')
        assert draft.value.ok
        picker.reload(wait_until='domcontentloaded')
        assert picker.locator('[data-count]').first.input_value()=='10'
        picker.on('dialog',lambda d:d.accept())
        with picker.expect_response(lambda r:'/submit' in r.url and r.request.method=='POST') as submission:
            picker.locator('#count button[type=submit]').click()
        assert submission.value.ok
        print("PASS picker: entered counts, recovered draft, submitted first round",flush=True)
        browser.close()
finally:
    fixture.terminate()
    fixture.wait(timeout=8)
