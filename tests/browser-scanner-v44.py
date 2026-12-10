"""Component browser test without a network server. Simulates storage success and failure."""
import io, re, tempfile, os
from pathlib import Path
from PIL import Image, ImageDraw
import fitz
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
core=(root/'public/scan-core.mjs').read_text().replace('export ', '')
dialog=re.sub(r'^import .*?;\n','',(root/'public/scan-dialog.mjs').read_text()).replace('export ', '')
img=Image.new('RGB',(800,1050),(54,60,59));draw=ImageDraw.Draw(img);draw.polygon([(80,60),(740,95),(710,980),(110,965)],fill=(205,203,198))
for y in range(150,850,36):draw.line((145,y,665,y+5), fill=(25,25,25), width=4)
draw.line((380,900,535,878),fill=(30,50,130),width=5)
buf=io.BytesIO();img.save(buf,format='JPEG',quality=90);picture=buf.getvalue()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
 for width,height in [(375,812),(1366,900)]:
  page=browser.new_page(viewport={'width':width,'height':height},accept_downloads=True);page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content('<html data-theme="dark"><body></body></html>');page.add_style_tag(content=(root/'public/cactus-bundle.css').read_text());page.add_script_tag(content=core+'\n'+dialog+'''\nwindow.openTest=()=>scannerDialog({onFile:async file=>{window.attempts=(window.attempts||0)+1;if(window.attempts===1)throw Error('Хранилище недоступно (тест)');window.saved=await file.arrayBuffer();},onSaved:()=>window.savedOk=true});''');page.evaluate('()=>{openTest()}')
  def photo():
   page.locator('[data-pick]').set_input_files({'name':'sample.jpg','mimeType':'image/jpeg','buffer':picture});page.locator('[data-add]').wait_for();page.locator('[data-add]').click();page.wait_for_function("document.querySelector('[data-count]').textContent!=='0'")
  page.locator('[data-pick]').set_input_files({'name':'sample.jpg','mimeType':'image/jpeg','buffer':picture});page.locator('[data-add]').wait_for();assert page.locator('[data-corner]').count()==4
  # Header and image must not overlap; footer stays in viewport.
  head=page.locator('.hr-scan-head').bounding_box();crop=page.locator('.scan-photo').bounding_box();assert crop['y']>=head['y']+head['height']-1,(head,crop);assert not page.locator('.scan-footer').is_visible();corner=page.locator('[data-corner]').first.bounding_box();assert abs(corner['width']-corner['height'])<2,corner
  if width<760:
   bounds=page.locator('dialog').bounding_box();assert abs(bounds['width']-width)<2 and abs(bounds['height']-height)<2,bounds
  x=corner['x']+corner['width']/2;y=corner['y']+corner['height']/2;page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+4,y+4);assert page.locator('[data-loupe]').is_visible();page.mouse.up();assert not page.locator('[data-loupe]').is_visible()
  page.locator('[data-preview]').click();page.locator('[data-result]').wait_for();page.locator('[data-add]').click();page.wait_for_function("document.querySelector('[data-count]').textContent==='1'")
  page.locator('[data-next]').click();photo();page.wait_for_function("document.querySelector('[data-count]').textContent==='2'")
  assert page.locator('.scan-page-thumb img').count()==2
  page.locator('[data-page="0"]').click();page.locator('[data-filter="mono"]').click();page.locator('[data-result]').wait_for();page.locator('[data-add]').click();page.locator('[data-page="0"]').wait_for();assert page.locator('[data-count]').inner_text()=='2'
  with page.expect_download() as dl:page.locator('[data-make]').click()
  pdf=fitz.open(dl.value.path());assert len(pdf)==2;assert all(x.get_images() for x in pdf);pdf[0].get_pixmap();pdf.close()
  page.locator('[data-save]').click();page.wait_for_function("document.querySelector('[data-status]').textContent.includes('Хранилище недоступно')");assert page.locator('[data-download]').is_visible();assert page.locator('[data-count]').inner_text()=='2'
  page.locator('[data-save]').click();page.wait_for_function('window.savedOk===true');assert page.locator('.scan-v44').count()==0;assert not errors,errors
  print(f'PASS Chromium {width}x{height}: crop, preview, 2-page PDF download, failed upload recovery, retry and attach',flush=True);page.close()
 browser.close()
