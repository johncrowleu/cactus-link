import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {styles} from '../tools/build-style-bundle.mjs';

test('seasonal selector, calendar logic and scene assets are absent from the shipped app',()=>{
 const html=readFileSync('public/index.html','utf8');
 const app=readFileSync('public/app.mjs','utf8');
 const css=readFileSync('public/cactus-bundle.css','utf8');
 assert.doesNotMatch(html,/data-scene|Сезонный фон/);
 assert.doesNotMatch(app,/seasonal-scene|sceneLabels|refreshScene|applyScene|Сезонный фон/);
 assert.doesNotMatch(css,/data-scene|\/scenes\//);
 for(const path of ['public/scenes','public/seasonal-scene.mjs','public/cactus-atmosphere.css','public/cactus-seasonal-quality.css'])assert.equal(existsSync(path),false,path);
 assert.ok(!styles.includes('cactus-atmosphere.css'));
 assert.ok(!styles.includes('cactus-seasonal-quality.css'));
});

test('appearance settings keep normal theme, sound, motion and HD controls only',()=>{
 const app=readFileSync('public/app.mjs','utf8');
 const block=app.slice(app.indexOf('function appearanceSettings'),app.indexOf('function animateAppearance'));
 assert.match(block,/id=\"theme\"/);
 assert.match(block,/id=\"motionSound\"/);
 assert.match(block,/id=\"motionEnabled\"/);
 assert.match(block,/id=\"graphicsHD\"/);
 assert.doesNotMatch(block,/#scene|Сезонный фон/);
});
