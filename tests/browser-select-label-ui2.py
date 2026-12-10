"""Regression: a wrapping HTML label must not activate a native SELECT after custom selection."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page()
    page.set_content('''<html data-theme="night"><body><form><label class="lab" id="label">Тема<select name="theme" id="theme" required><option value="night">Dark Cactus</option><option value="mint">Cactus Light</option><option value="ocean">Star Blue</option><option value="dusk">Deep Blue</option><option value="glass">Cactus Glass</option></select></label><button type="reset">Reset</button></form></body></html>''')
    page.add_style_tag(content=(root/'public/cactus-bundle.css').read_text())
    page.add_script_tag(content=(root/'public/ui-controls.mjs').read_text()+'\ninstallControls();',type='module')
    trigger=page.locator('.cl-select-trigger');trigger.wait_for()
    page.evaluate('''()=>{window.nativeClicks=0;window.changes=0;const s=document.querySelector('#theme');s.addEventListener('click',()=>nativeClicks++);s.addEventListener('change',()=>{changes++;document.documentElement.dataset.theme=s.value;});}''')
    for i,theme in enumerate(['night','mint','ocean','dusk','glass']):
        trigger.click();page.locator('[role=option]').nth(i).click()
        assert page.evaluate('nativeClicks')==0,'Native picker was activated by LABEL'
        assert page.evaluate('document.activeElement.classList.contains("cl-select-trigger")')
        assert page.locator('#theme').input_value()==theme
        assert page.locator('.cl-select-options:popover-open').count()==0
        assert page.evaluate('new FormData(document.querySelector("form")).get("theme")')==theme
    assert page.evaluate('changes')==4
    # Clicking the label text opens the custom menu, not the native picker.
    page.locator('#label').click(position={'x':5,'y':5});assert page.locator('.cl-select-options:popover-open').count()==1
    page.keyboard.press('Escape');assert page.locator('.cl-select-options:popover-open').count()==0
    trigger.press('Enter');trigger.press('Home');trigger.press('Enter');assert page.locator('#theme').input_value()=='night'
    assert page.evaluate('nativeClicks')==0
    print('PASS: five themes, zero native activation, label click, focus, keyboard, form value')
    browser.close()
