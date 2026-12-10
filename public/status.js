const status=document.querySelector('#status');
async function check(){status.textContent='Проверка базы…';try{const r=await fetch('/api/health',{cache:'no-store'});const d=await r.json();status.textContent=r.ok&&d.ok?'База подключена.':'База пока не готова.';}catch{status.textContent='Нет связи с API.';}}
document.querySelector('#retry').addEventListener('click',check);check();
