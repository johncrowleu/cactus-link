"""Actual spreadsheet controller in Chromium; verify pointer/keyboard and no mutation during selection."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'public'
source=(root/'revision-grid.mjs').read_text()+'\nwindow.bindRevisionGrid=bindRevisionGrid;'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    p=browser.new_page(viewport={'width':1000,'height':750})
    p.set_content('<table id="grid"><tbody>'+''.join('<tr>'+''.join(f'<td><input data-cell="{r}:{c}" value="{r*3+c+1}"></td>' for c in range(3))+'</tr>' for r in range(4))+'</tbody></table>')
    p.add_script_tag(content=source,type='module');p.wait_for_function('typeof window.bindRevisionGrid === "function"')
    p.evaluate('''() => {window.updates=0;window.ctrl=bindRevisionGrid(document.querySelector('#grid'),{selector:'[data-cell]',coords:x=>x.dataset.cell.split(':').map(Number),changed:cells=>updates+=cells.length});}''')
    cell=lambda r,c:p.locator(f'[data-cell="{r}:{c}"]')
    cell(0,0).click();assert cell(0,0).evaluate('(x)=>x.readOnly');assert p.locator('.rv-excel-selected').count()==1;assert p.evaluate('updates')==0
    cell(1,1).click(modifiers=['Shift']);assert p.locator('.rv-excel-selected').count()==4
    p.keyboard.press('Delete');assert all(cell(r,c).input_value()=='' for r in (0,1) for c in (0,1));assert cell(0,2).input_value()=='3'
    cell(2,0).dblclick();assert cell(2,0).is_editable();cell(2,0).fill('77');p.keyboard.press('Enter');assert cell(2,0).input_value()=='77';assert cell(3,0).evaluate('(x)=>x===document.activeElement&&x.readOnly')
    p.keyboard.press('8');assert cell(3,0).input_value()=='8';p.keyboard.press('Escape');assert cell(3,0).input_value()=='10'
    cell(0,0).click();a=cell(0,0).bounding_box();z=cell(2,2).bounding_box();p.mouse.move(a['x']+a['width']/2,a['y']+a['height']/2);p.mouse.down();p.mouse.move(z['x']+z['width']/2,z['y']+z['height']/2,steps=12);p.mouse.up();assert p.locator('.rv-excel-selected').count()==9
    p.keyboard.press('Delete');assert all(cell(r,c).input_value()=='' for r in range(3) for c in range(3));assert cell(3,0).input_value()=='10'
    print('PASS: single/double click, shift and drag selection, Delete, direct typing, Escape, Enter')
    browser.close()
