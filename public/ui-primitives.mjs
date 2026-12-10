// Shared, non-business interface primitives. Preserve the original buttons,
// event listeners, forms and identifiers; decorate only known symbol buttons.
const icons = Object.freeze({
  '×': ['M6 6l12 12M18 6 6 18','Закрыть'],
  '✎': ['M4 16v4h4L20 8l-4-4L4 16ZM14 6l4 4','Редактировать'],
  '←': ['M20 12H4m7-7-7 7 7 7','Предыдущая страница'],
  '→': ['M4 12h16m-7-7 7 7-7 7','Следующая страница'],
  '↑': ['M12 20V4m-7 7 7-7 7 7','Переместить выше'],
  '↓': ['M12 4v16m-7-7 7 7 7-7','Переместить ниже'],
  '↻': ['M20 11a8 8 0 1 0-2 6m2-13v7h-7','Обновить'],
  '＋': ['M12 5v14M5 12h14','Добавить строку'],
});
const scrollSelector='.summary-scroll,.rv-inputgrid,.table-wrap,.rv-summary-table';
const buttonSelector='button:not([data-ui-icon]):not([data-calc-key])';
const palette=Object.freeze({night:'#12141f',mint:'#f5f4ef',ocean:'#111724',dusk:'#0e1421',glass:'#121923'});
export function themeColor(theme){return palette[theme]||palette.night;}
export function syncThemeChrome(doc=document){
  const color=themeColor(doc.documentElement.dataset.theme);
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content',color);
  doc.querySelector('meta[name="color-scheme"]')?.setAttribute('content',doc.documentElement.dataset.theme==='mint'?'light':'dark');
}
function decorateButton(button){
  if(button.childElementCount||button.closest('.calcKeys,.month-grid'))return;
  const glyph=button.textContent.trim(),icon=icons[glyph];
  if(!icon)return;
  // An unlabeled × may also mean delete. Only infer names which are unambiguous.
  const label=button.getAttribute('aria-label')||button.title||(!['×','✎'].includes(glyph)?icon[1]:'');
  if(!label)return;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
  path.setAttribute('d',icon[0]);svg.append(path);
  button.setAttribute('aria-label',label);button.dataset.uiIcon=glyph;
  if(!button.title)button.title=label;
  button.replaceChildren(svg);
}
function decorateRegion(region){
  if(region.dataset.uiScroll)return;
  if(!region.querySelector('table'))return;
  region.dataset.uiScroll='true';
  if(!region.hasAttribute('tabindex'))region.tabIndex=0;
  if(!region.hasAttribute('role'))region.setAttribute('role','region');
  if(!region.hasAttribute('aria-label')&&!region.hasAttribute('aria-labelledby')){
    const heading=region.closest('.panel')?.querySelector('h2,h3')?.textContent.trim();
    region.setAttribute('aria-label',heading?`${heading} — таблица`:'Таблица с прокруткой');
  }
}
let installed=false;
export function installPrimitives(){
  if(installed)return;installed=true;
  function scan(node){
    if(node.nodeType!==1)return;
    if(node.matches(buttonSelector))decorateButton(node);
    node.querySelectorAll(buttonSelector).forEach(decorateButton);
    if(node.matches(scrollSelector))decorateRegion(node);
    node.querySelectorAll(scrollSelector).forEach(decorateRegion);
    const region=node.closest(scrollSelector);if(region)decorateRegion(region);
  }
  scan(document.body);syncThemeChrome();
  const observer=new MutationObserver(records=>{
    for(const record of records)for(const node of record.addedNodes)scan(node);
  });
  observer.observe(document.body,{subtree:true,childList:true});
  new MutationObserver(()=>syncThemeChrome()).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
}
