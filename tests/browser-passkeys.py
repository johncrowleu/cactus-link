"""Real Worker + SQLite + Chromium virtual CTAP2 authenticator. No live accounts."""
from playwright.sync_api import sync_playwright
import subprocess,json,os
from pathlib import Path
root=Path(__file__).resolve().parents[1]
child=subprocess.Popen(['node','tests/launch-http-fixture.mjs'],cwd=root,env={**os.environ,'CACTUS_TEST_HOST':'localhost'},stdout=subprocess.PIPE,stderr=open('/tmp/link67-fixture.log','w'),text=True)
try:
 info=json.loads(child.stdout.readline()); origin=info['origin']; password=info['password']
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  for width,ua in [(375,'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'),(412,'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'),(1440,'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36')]:
   context=browser.new_context(viewport={'width':width,'height':850},user_agent=ua)
   page=context.new_page(); page.set_default_timeout(10000)
   cdp=context.new_cdp_session(page);cdp.send('WebAuthn.enable');auth=cdp.send('WebAuthn.addVirtualAuthenticator',{'options':{'protocol':'ctap2','transport':'internal','hasResidentKey':True,'hasUserVerification':True,'isUserVerified':True,'automaticPresenceSimulation':True}})['authenticatorId']
   page.goto(origin);page.locator('#passkeyLogin').wait_for();assert not page.locator('#login').is_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');page.locator('#passwordLogin').click();page.locator('#login [name=email]').fill('owner');page.locator('#login [name=password]').fill(password);page.locator('#login button').click();page.wait_for_function("!document.querySelector('#login')")
   page.goto(origin+'/#settings');page.locator('#addPasskey').wait_for();page.locator('#addPasskey').click();page.locator('#passkeyEnroll input').fill(password);page.locator('#passkeyEnroll button').click();page.wait_for_function("document.querySelector('#passkeyStatus')?.textContent==='Ключ доступа подключён.'")
   credentials=cdp.send('WebAuthn.getCredentials',{'authenticatorId':auth})['credentials'];assert len(credentials)==1 and credentials[0]['isResidentCredential'];page.locator('[data-remove-key]').first.wait_for();assert page.locator('[data-remove-key]').count()>=1
   context.clear_cookies();page.goto(origin);page.locator('#passkeyLogin').click();page.wait_for_function("!document.querySelector('#login')");assert page.evaluate("fetch('/api/me').then(r=>r.json()).then(d=>d.user.id)")=='demo-v24-owner'
   page.goto(origin+'/#settings');page.locator('[data-remove-key]').wait_for();page.on('dialog',lambda d:d.accept());page.locator('[data-remove-key]').first.click();page.wait_for_function("!document.querySelector('[data-remove-key]') || document.querySelector('#login')");assert page.evaluate("fetch('/api/me').then(r=>r.json()).then(d=>d.user===null)")
   print('PASS virtual WebAuthn + real Worker',width,flush=True);context.close()
  browser.close()
finally:
 child.terminate();child.wait(timeout=5)
