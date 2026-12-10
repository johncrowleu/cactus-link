// The planner is a separate document so its SVG tools, keyboard shortcuts and
// responsive styles do not interfere with other Link views or split panes.
export async function warehouseSpaceView({layout,user,alive}){
 layout('<section class="warehouse-space-shell"><div class="warehouse-space-loading" role="status">Загрузка конструктора склада…</div></section>');
 const host=document.querySelector('.warehouse-space-shell');
 try{
  const response=await fetch('/warehouse-space.html?v=26.12.65',{cache:'no-cache'});
  if(!response.ok)throw Error('Не удалось загрузить конструктор.');
  const source=await response.text();if(!alive()||!host?.isConnected)return;
  const frame=document.createElement('iframe');frame.title='Конструктор склада CACTUS SPACE';frame.className='warehouse-space-frame';
  frame.setAttribute('allowfullscreen','');frame.setAttribute('allow','fullscreen');
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-modals allow-downloads');
  const config=JSON.stringify({employee:String(user.id),origin:location.origin,theme:document.documentElement.dataset.theme}).replaceAll('<','\\u003c');
  frame.srcdoc=source.replace('<!-- LINK_CONFIG -->','<script>window.CACTUS_SPACE_LINK='+config+';</script>');
  host.replaceChildren(frame);
 }catch(e){if(alive()&&host?.isConnected){host.textContent=e.message;const b=document.createElement('button');b.textContent='Повторить';b.onclick=()=>warehouseSpaceView({layout,user,alive});host.append(b);}}
}
