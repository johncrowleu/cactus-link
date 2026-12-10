import {RELEASE} from '../src/diagnostics.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {themeColor,syncThemeChrome} from '../public/ui-primitives.mjs';

test('Preview and work entrypoints use identical assets and different auth mode',()=>{
  const work=readFileSync('public/index.html','utf8'),preview=readFileSync('public/preview.html','utf8');
  assert.equal(work.replace('data-mode="work"','data-mode="test"'),preview);
  assert.ok(work.includes('/cactus-bundle.css?v='+RELEASE));
  assert.ok(work.includes('/app.mjs?v='+RELEASE)||work.includes('/app-fast.mjs?v='+RELEASE));
});
test('Every supported theme synchronizes the PWA chrome and color scheme',()=>{
  let changes={};
  const doc={documentElement:{dataset:{theme:'night'}},querySelector:selector=>({setAttribute:(k,v)=>changes[selector]=v})};
  const themes=['night','mint','ocean','dusk','glass'];
  assert.equal(new Set(themes.map(themeColor)).size,5);
  for(const theme of themes){doc.documentElement.dataset.theme=theme;syncThemeChrome(doc);assert.equal(changes['meta[name="theme-color"]'],themeColor(theme));assert.equal(changes['meta[name="color-scheme"]'],theme==='mint'?'light':'dark');}
  assert.equal(themeColor('not-a-theme'),themeColor('night'));
});
