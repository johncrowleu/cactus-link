import { dayMinutes, verifiedCalendar } from './production-calendar.mjs?v=26.11.24';
// Calendar overlay: native date value, constraints and form submission stay intact.
export function installDateControls(){
 if(!HTMLElement.prototype.showPopover)return;
 const seen=new WeakSet();let active=null;
 const fmt=(y,m,d)=>`${String(y).padStart(4,'0')}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
 const parts=s=>s?.split('-').map(Number)||[];
 const localToday=()=>{const d=new Date();return fmt(d.getFullYear(),d.getMonth(),d.getDate());};
 const days=(y,m)=>new Date(y,m+1,0).getDate();
 function close(focus=false){if(!active)return;const a=active;active=null;try{a.panel.hidePopover();}catch{}a.button.setAttribute('aria-expanded','false');if(focus&&a.button.isConnected)a.button.focus();}
 function enhance(input){if(seen.has(input)||!input.parentNode)return;seen.add(input);
  const wrap=document.createElement('div');wrap.className='cl-date-wrap';input.before(wrap);wrap.append(input);
  const button=document.createElement('button');button.type='button';button.className='cl-date-toggle';button.setAttribute('aria-label','Выбрать дату');button.setAttribute('aria-expanded','false');button.setAttribute('aria-haspopup','dialog');button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h2m4 0h2"/></svg>';wrap.append(button);
  const panel=document.createElement('div');panel.className='cl-date-panel';panel.popover='manual';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Календарь');wrap.append(panel);
  let y,m;const sync=()=>{button.disabled=input.matches(':disabled')||input.readOnly;if(button.disabled&&active?.input===input)close();};
  const position=()=>{const r=wrap.getBoundingClientRect(),v=window.visualViewport,x=v?.offsetLeft||0,t=v?.offsetTop||0,w=v?.width||innerWidth,h=v?.height||innerHeight;const pw=Math.min(320,w-20),ph=Math.min(panel.scrollHeight+2,h-20);panel.style.width=pw+'px';panel.style.maxHeight=ph+'px';panel.style.left=Math.max(x+10,Math.min(r.left,x+w-pw-10))+'px';panel.style.top=Math.max(t+10,Math.min(r.bottom+6,t+h-ph-10))+'px';if(r.bottom+ph+6>t+h&&r.top-ph-6>=t)panel.style.top=(r.top-ph-6)+'px';};
  function select(value){if(button.disabled)return;input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));close(true);}
  function allowed(value){const probe=input.cloneNode();probe.value=value;return probe.validity.valid;}
  function shift(by){const d=new Date(y,m+by,1);y=d.getFullYear();m=d.getMonth();if(y<1900||y>2199){y=Math.max(1900,Math.min(2199,y));m=by<0?0:11;}draw();}
  function draw(){const current=input.value,today=localToday();const first=(new Date(y,m,1).getDay()+6)%7;
   panel.innerHTML='<div class="cl-date-head"><button type="button" data-step="-1" aria-label="Предыдущий месяц">‹</button><select aria-label="Месяц" data-date-month></select><input aria-label="Год" data-date-year type="text" inputmode="numeric" maxlength="4"><button type="button" data-step="1" aria-label="Следующий месяц">›</button></div><div class="cl-date-grid"></div><div class="cl-date-foot"><button type="button" data-today>Сегодня</button><button type="button" data-clear>Очистить</button><button type="button" data-close>Закрыть</button></div>';
   // Calendar's own selector is deliberately native to avoid nested popovers.
   const month=panel.querySelector('[data-date-month]');month.dataset.nativeControl='true';for(let i=0;i<12;i++)month.add(new Option(new Intl.DateTimeFormat('ru-RU',{month:'long'}).format(new Date(2024,i,1)),String(i)));month.value=String(m);month.onchange=()=>{m=+month.value;draw();};
   const year=panel.querySelector('[data-date-year]');year.value=y;year.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();year.blur();}};year.onchange=()=>{if(/^\d{4}$/.test(year.value)&&+year.value>=1900&&+year.value<=2199){y=+year.value;draw();}else year.value=y;};
   const grid=panel.querySelector('.cl-date-grid');for(const label of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']){const el=document.createElement('span');el.textContent=label;grid.append(el);}for(let i=0;i<first;i++)grid.append(document.createElement('span'));
   for(let day=1;day<=days(y,m);day++){const value=fmt(y,m,day),b=document.createElement('button');b.type='button';b.textContent=day;b.dataset.date=value;const weekend=(first+day-1)%7>=5,off=dayMinutes(value)===0;b.dataset.weekend=String(weekend&&off);b.dataset.holiday=String(!weekend&&off&&verifiedCalendar(value));b.dataset.today=String(value===today);b.setAttribute('aria-pressed',String(value===current));b.setAttribute('aria-label',new Intl.DateTimeFormat('ru-RU',{dateStyle:'full'}).format(new Date(y,m,day)));b.disabled=!allowed(value);b.onclick=()=>select(value);grid.append(b);}
   panel.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>shift(+b.dataset.step));const t=panel.querySelector('[data-today]');t.disabled=!allowed(today);t.onclick=()=>select(today);const c=panel.querySelector('[data-clear]');c.disabled=input.required;c.onclick=()=>select('');panel.querySelector('[data-close]').onclick=()=>close(true);position();
  }
  function show(){sync();if(button.disabled)return;if(active?.input===input){close(true);return;}close();const a=parts(input.value||localToday());y=a[0];m=a[1]-1;try{panel.showPopover();}catch{return;}active={input,button,panel,wrap,position};button.setAttribute('aria-expanded','true');draw();panel.querySelector('[aria-pressed=true]:not(:disabled),[data-today=true]:not(:disabled),[data-close]')?.focus();}
  button.onclick=show;input.addEventListener('keydown',e=>{if(e.altKey&&e.key==='ArrowDown'){e.preventDefault();show();}});panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}else if(e.key==='Tab'){const list=[...panel.querySelectorAll('button:not(:disabled),select,input')];if(e.shiftKey&&document.activeElement===list[0]){e.preventDefault();list.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===list.at(-1)){e.preventDefault();list[0]?.focus();}}});
  new MutationObserver(sync).observe(input,{attributes:true,attributeFilter:['disabled','readonly']});sync();
 }
 const scan=n=>{if(n.nodeType!==1)return;if(n.matches('input[type=date]'))enhance(n);n.querySelectorAll('input[type=date]').forEach(enhance);};scan(document.body);
 new MutationObserver(records=>{if(active&&!active.input.isConnected)close();for(const r of records)for(const n of r.addedNodes)scan(n);}).observe(document.body,{childList:true,subtree:true});
 document.addEventListener('pointerdown',e=>{if(active&&!active.wrap.contains(e.target))close();},true);document.addEventListener('scroll',e=>{if(active&&!active.panel.contains(e.target))active.position();},true);window.addEventListener('resize',()=>active?.position());window.visualViewport?.addEventListener('resize',()=>active?.position());window.addEventListener('hashchange',()=>close());document.addEventListener('close',()=>close(),true);
}
