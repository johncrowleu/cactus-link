import {mountTetris} from './play-tetris.mjs?v=26.12.65';
import {mountCasino} from './play-casino.mjs?v=26.12.65';
import {playSound} from './play-sounds.mjs?v=26.12.65';
const r=n=>{const a=new Uint32Array(1),lim=2**32-2**32%n;do{crypto.getRandomValues(a)}while(a[0]>=lim);return a[0]%n};
const games={mines:'Сапёр',tetris:'Тетрис',typing:'Клавиатурные гонки',wheel:'Колесо удачи',casino:'Казино'};
export const arcadeNames=games;

export function arcade(host,kind,{esc:h,user,alive}){
 let casinoStop=null,dead=false,timer=null,childStop=null,started=Date.now(),keyHandler=null;
 const record=(result,score,audible=true)=>{if(audible)playSound(['Победа','Совпадение','Угадал'].includes(result)?'win':['Поражение','Перебор'].includes(result)?'lose':'finish');};
 const stop=()=>{casinoStop?.();dead=true;clearInterval(timer);if(keyHandler)window.removeEventListener('keydown',keyHandler,true);childStop?.();childStop=null};
 const valid=()=>!dead&&host.isConnected&&alive();
 const show=html=>{if(valid())host.innerHTML=html};
 const on=(selector,fn)=>host.querySelectorAll(selector).forEach(b=>b.onclick=()=>{playSound('click');fn(b)});
 const reset=()=>{playSound('click');stop();childStop=arcade(host,kind,{esc:h,user,alive})};
 const head=(text)=>`<div class="row between"><h2>${games[kind]}</h2><button data-restart>Новая игра</button></div><p class="muted">${text}</p>`;
 const restart=()=>on('[data-restart]',reset);

 if(kind==='mines'){
  let board=Array(81).fill(0),seen=new Set(),flags=new Set(),mines=null,done=false,flagMode=false;
  const near=i=>Array.from({length:81},(_,j)=>j).filter(j=>j!==i&&Math.abs(j%9-i%9)<=1&&Math.abs(Math.floor(j/9)-Math.floor(i/9))<=1);
  const reveal=i=>{if(flags.has(i)||seen.has(i))return;seen.add(i);if(mines.has(i)){done=true;record('Поражение',0);return}if(!board[i])near(i).forEach(reveal)};
  function draw(){show(head(done?(seen.size===71?'Победа!':'Игра завершена'):'9 × 9 · 10 мин')+`<div class="row"><button data-flag aria-pressed="${flagMode}">🚩 Флаг</button><span>Флаги: ${flags.size}/10</span></div><div class="play-board mines" style="--cols:9">${board.map((n,i)=>`<button data-cell="${i}" class="${seen.has(i)?'open':''}" ${done?'disabled':''}>${done&&mines?.has(i)?'✹':seen.has(i)?n||'':flags.has(i)?'⚑':'·'}</button>`).join('')}</div>`);restart();on('[data-flag]',()=>{flagMode=!flagMode;draw()});on('[data-cell]',b=>{let i=+b.dataset.cell;if(flagMode){if(!seen.has(i)){if(flags.has(i))flags.delete(i);else flags.add(i)}}else if(!flags.has(i)){if(!mines){mines=new Set();while(mines.size<10){let j=r(81);if(j!==i&&!near(i).includes(j))mines.add(j)}board=board.map((_,j)=>near(j).filter(k=>mines.has(k)).length);started=Date.now()}reveal(i);if(!done&&seen.size===71){done=true;record('Победа',Math.round((Date.now()-started)/1000))}}draw()});host.querySelectorAll('[data-cell]').forEach(b=>b.oncontextmenu=e=>{e.preventDefault();if(!done&&!seen.has(+b.dataset.cell)){let i=+b.dataset.cell;if(flags.has(i))flags.delete(i);else flags.add(i);draw()}})}
  draw();
  return stop;
 }

 if(kind==='typing'){
  const phrases=['Быстрая и точная работа помогает всей команде достигать результата.','На складе каждый товар должен находиться на своём месте.','Внимательность к деталям и порядок экономят время каждый день.'];
  let phrase=phrases[r(phrases.length)],start=0,done=false;
  show(head('Набери текст точно, не копируя его.')+`<p class="play-phrase">${phrase}</p><textarea id="playTyped" rows="3" placeholder="Начни печатать"></textarea><p id="playTypingResult" aria-live="polite">Время начнётся с первого символа.</p>`);
  restart();
  let box=host.querySelector('textarea');
  box.onpaste=e=>e.preventDefault();
  box.oninput=()=>{if(done)return;if(!start)start=Date.now();let v=box.value,correct=[...v].filter((c,i)=>c===phrase[i]).length,acc=Math.round(correct/Math.max(1,v.length)*100);host.querySelector('#playTypingResult').textContent=`Точность: ${acc}%`;if(v===phrase){done=true;box.disabled=true;let speed=Math.round(v.length/Math.max(1,(Date.now()-start)/1000)*60);host.querySelector('#playTypingResult').textContent=`${speed} знаков/мин · 100%`;record('Завершено',speed)}};
  return stop;
 }

 if(kind==='wheel'){
  show(head('Случайный выбор из списка. Имена не отправляются на сервер.')+`<label class="lab">Участники или варианты, по одному в строке<textarea rows="6" placeholder="Анна&#10;Иван&#10;Мария"></textarea></label><button class="primary" data-spin>Выбрать случайно</button><div class="play-result" aria-live="polite"></div>`);
  restart();
  on('[data-spin]',()=>{let a=host.querySelector('textarea').value.split('\n').map(s=>s.trim()).filter(Boolean);if(a.length<2){host.querySelector('.play-result').textContent='Добавь минимум два варианта.';return}let v=a[r(a.length)];host.querySelector('.play-result').textContent=v;record('Выбрано',null)});
  return stop;
 }

 if(kind==='casino'){
  show(`<div class="row between"><h2>${games[kind]}</h2><button data-restart>Новая игра</button></div><div class="play-casino-toolbar"><button data-casino="roulette">Рулетка</button><button data-casino="slots">Автомат</button><button data-casino="blackjack">Блэкджек</button></div><div id="casinoTable"></div>`);
  restart();casinoStop=mountCasino(host,{valid,record,r});return stop;
 }

 if(kind==='tetris'){
  const dispose=mountTetris(host,{user,valid,record,r});return ()=>{dispose();stop()};
 }

 return stop;
}

