"""HR kebab popover must paint above following employee cards in HD mode."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

root = Path(__file__).resolve().parents[1] / 'public'
css = (root / 'cactus-bundle.css').read_text()
html = f'''<!doctype html>
<html data-theme="mint" data-graphics="hd" data-motion="on">
<head><meta charset="utf-8"><style>{css}</style></head>
<body class="signed-in">
<main class="container"><div id="root"><div class="page">
<div class="directory-list directory-groups"><section class="employee-department">
<div class="employee-department-head"><h3>Склад</h3></div>
<article class="item-card employee-card" data-employee-id="first">
 <div class="employee-main"><div class="employee-copy"><strong>Первый сотрудник</strong></div></div>
 <div class="row staff-actions"><details class="employee-kebab" open>
  <summary>⋮</summary><div class="employee-kebab-menu">
   <form><strong>Перевести сотрудника</strong><label class="lab">В подразделение<select><option>Отдел</option></select></label>
   <label class="lab">Дата вступления<input type="date"></label><button class="primary">Отправить</button></form>
   <form><label>Дата увольнения<input type="date"></label><button class="danger">Уволить</button></form>
  </div>
 </details></div>
</article>
<article class="item-card employee-card" data-employee-id="second">
 <div class="employee-main"><div class="employee-copy"><strong>Следующий сотрудник</strong></div></div>
</article>
</section></div></div></div></main>
</body></html>'''

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CACTUS_CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
    for width, height in ((1440, 900), (375, 850)):
        page = browser.new_page(viewport={'width': width, 'height': height})
        page.set_content(html)
        page.wait_for_timeout(650)  # let the HD entrance animations finish
        result = page.evaluate('''() => {
          const menu = document.querySelector('.employee-kebab-menu');
          const next = document.querySelector('[data-employee-id="second"]');
          const m = menu.getBoundingClientRect(), n = next.getBoundingClientRect();
          const x = Math.max(m.left + 12, Math.min(m.right - 12, n.left + 24));
          const y = Math.max(m.top + 12, n.top + 12);
          const hit = document.elementFromPoint(x, y);
          return {overlap: m.bottom > n.top && m.top < n.bottom,
                  menuHit: !!hit?.closest('.employee-kebab-menu'),
                  withinViewport: m.left >= 0 && m.right <= innerWidth + 1};
        }''')
        assert result['overlap'], (width, result)
        assert result['menuHit'], (width, result)
        assert result['withinViewport'], (width, result)
        if os.environ.get('CACTUS_SCREENSHOTS'):
            page.screenshot(path=f"{os.environ['CACTUS_SCREENSHOTS']}/employee-kebab-{width}.png", full_page=True)
        page.close()
        print('PASS employee action menu overlays next card', width, flush=True)
    browser.close()
