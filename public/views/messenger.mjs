import {presenceLabel} from '../chat-presence.mjs?v=26.12.20';
import {refreshIntervals} from '../network-refresh.mjs?v=26.11.42';
import {mergeMessages,nearBottom,reconcileMessages,makeChatDrafts,makeSendAttempt} from '../chat-state.mjs?v=0.2.4';
import {reactionChoices,reactionDefinition,reactionIcon,newReactions} from '../chat-reactions.mjs?v=26.12.12';
import {emojiGroups,emojiButtons,insertAtCursor,stickerSource,stickerName} from '../chat-expressions.mjs?v=0.1.0';

export function createMessengerViews(appContext) {
const drafts=makeChatDrafts({getEmployeeId:()=>appContext.user?.id,api:(path,data)=>appContext.api(path,data)});
const accept='.pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.zip,.gif,.mp4,.webm,.mov,.mp3,.ogg,.wav,.m4a';
const dateTime=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Vladivostok'});
const dateDay=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Vladivostok'});
const stamp=value=>{if(!value)return '';const date=new Date(value);return Number.isFinite(+date)?dateTime.format(date):'';};

function watchChat(query,refresh,status=()=>{},refreshPresence=()=>{}){
 appContext.disconnectChat?.();
 let socket,reconnect,timer,closed=false,failures=0,running=false,pending=false,connected=false,lastSync=0;
 const schedule=()=>{
  pending=true;
  if(document.hidden||closed||running||timer||navigator.onLine===false)return;
  timer=setTimeout(async()=>{
   timer=null;running=true;pending=false;
   try{await refresh();lastSync=Date.now();if(!closed)status(connected?'live':'poll');}
   catch(error){if(!closed){if([403,404].includes(error.status)){status('denied');appContext.disconnectChat?.();}else status('retry');}}
   finally{running=false;if(pending)schedule();}
  },110);
 };
 function connect(){
  if(!query||closed||document.hidden||socket||navigator.onLine===false)return;
  try{const address=new URL('/api/chat/live?'+new URLSearchParams(query),location.href);address.protocol=address.protocol==='https:'?'wss:':'ws:';socket=new WebSocket(address);}
  catch{status('poll');return;}
  socket.onopen=()=>{if(closed)return;connected=true;failures=0;status('live');schedule();};
  socket.onmessage=event=>{if(closed)return;if(event.data==='refresh')schedule();else if(event.data==='closed'){status('denied');appContext.disconnectChat?.();}};
  socket.onclose=event=>{socket=null;connected=false;if(closed)return;if(event.code===4003){status('denied');appContext.disconnectChat?.();return;}status('poll');reconnect=setTimeout(()=>{reconnect=null;connect();},Math.min(120000,2000*2**Math.min(++failures,6)));};
 }
 const resume=()=>{if(!document.hidden){void refreshPresence();schedule();if(!socket&&!closed){clearTimeout(reconnect);reconnect=null;connect();}}};
 const offline=()=>status('offline');
 document.addEventListener('visibilitychange',resume);window.addEventListener('focus',resume);window.addEventListener('online',resume);window.addEventListener('offline',offline);
 const onPush=e=>{if(e.data?.type==='cactus-push'&&!e.data.test&&e.data.kind==='message')schedule();};
 navigator.serviceWorker?.addEventListener('message',onPush);
 const poll=setInterval(()=>{if(!document.hidden&&navigator.onLine!==false){void refreshPresence();if(Date.now()-lastSync>=(connected?refreshIntervals.chatLive:refreshIntervals.chatFallback))schedule();if(!socket&&!reconnect)connect();}},refreshIntervals.chatFallback);
 connect();void refreshPresence();
 appContext.disconnectChat=()=>{
  closed=true;navigator.serviceWorker?.removeEventListener('message',onPush);clearTimeout(reconnect);clearTimeout(timer);clearInterval(poll);
  document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume);window.removeEventListener('online',resume);window.removeEventListener('offline',offline);
  if(socket&&socket.readyState<=1)socket.close();socket=null;
 };
}

function chatAvatar(person,isGroup=false,extra=''){
 const name=isGroup?person?.title:person?.name,id=person?.id;
 const initial=isGroup?'#':String(name||'?').trim().slice(0,1).toUpperCase();
 const image=!isGroup&&person?.avatar_version&&id?`<img data-chat-avatar src="/api/chat/people/${encodeURIComponent(id)}/avatar?v=${encodeURIComponent(person.avatar_version)}" alt="" loading="lazy">`:'';
 return `<span class="chat-avatar ${isGroup?'group-avatar':''} ${extra}" aria-hidden="true"><span>${appContext.esc(initial)}</span>${image}</span>`;
}
function bindAvatars(scope=appContext.root){
 for(const image of scope.querySelectorAll('img[data-chat-avatar]')){if(image.dataset.avatarBound)continue;image.dataset.avatarBound='1';image.onerror=()=>image.remove();}
}
function messagePreview(item){
 const summary=item.last_text?appContext.plainMentions(item.last_text):item.last_sticker?`Стикер · ${stickerName(item.last_sticker)}`:item.last_file?'Вложение · '+item.last_file:item.type==='group'?'Групповой чат':'Начать переписку';
 return (item.last_sender===appContext.user.id?'Вы: ':'')+summary;
}
function chatRows(people,groups,peer,group){
 const entries=[...people.map(person=>({...person,label:person.name,type:'person',href:'#messages/'+encodeURIComponent(person.id)})),...groups.map(item=>({...item,label:item.title,type:'group',href:'#groups/'+encodeURIComponent(item.id)}))];
 const recent=entries.filter(item=>item.last_at).sort((a,b)=>String(b.last_at).localeCompare(String(a.last_at))||b.last_seq-a.last_seq);
 const other=entries.filter(item=>!item.last_at);
 const render=item=>{
  const selected=item.type==='person'?item.id===peer:item.id===group;
  return `<a class="btn chat-contact ${selected?'primary':''}" href="${appContext.esc(item.href)}" ${selected?'aria-current="page"':''} data-chat-search="${appContext.esc(item.label)}" data-chat-unread="${Number(item.unread)||0}">${chatAvatar(item,item.type==='group')}<span class="chat-contact-main"><strong>${appContext.esc(item.label)}</strong><small>${appContext.esc(messagePreview(item))}</small></span><span class="chat-contact-meta"><small>${stamp(item.last_at)}</small>${item.unread?`<span class="flag" aria-label="${item.unread} непрочитанных">${item.unread>99?'99+':item.unread}</span>`:''}</span></a>`;
 };
 return (recent.length?'<h3>Недавние</h3>'+recent.map(render).join(''):'')+(other.length?'<h3>Новые диалоги</h3>'+other.map(render).join(''):'')+(!entries.length?'<p>Пока нет доступных собеседников.</p>':'')+'<p class="chat-filter-empty" hidden>Ничего не найдено.</p>';
}
function chatContactList(people,groups,peer,group){
 return `<div class="chat-filter-tools"><input id="chatFilter" class="chat-filter" type="search" placeholder="Найти чат…" aria-label="Найти чат"><button type="button" id="chatUnreadFilter" aria-pressed="false" title="Непрочитанные" aria-label="Непрочитанные">Непрочит.</button></div><output id="chatFilterCount" class="chat-filter-count" role="status" aria-live="polite"></output><div class="chat-contact-rows">${chatRows(people,groups,peer,group)}</div>`;
}
function bindChatFilter(){
 const filter=appContext.$('chatFilter'),unread=appContext.$('chatUnreadFilter');if(!filter||!unread)return;
 const apply=()=>{
  const query=filter.value.trim().toLocaleLowerCase('ru'),onlyUnread=unread.getAttribute('aria-pressed')==='true',rows=filter.closest('.contacts').querySelectorAll('a');let count=0;
  for(const row of rows){row.hidden=!!((query&&!(row.dataset.chatSearch||row.textContent).toLocaleLowerCase('ru').includes(query))||(onlyUnread&&!Number(row.dataset.chatUnread)));if(!row.hidden)count++;}
  for(const heading of filter.closest('.contacts').querySelectorAll('.chat-contact-rows h3')){let visible=false;for(let el=heading.nextElementSibling;el?.matches('a');el=el.nextElementSibling)if(!el.hidden)visible=true;heading.hidden=!visible;}
  const empty=filter.closest('.contacts').querySelector('.chat-filter-empty');if(empty){empty.hidden=(!query&&!onlyUnread)||count>0;empty.textContent=onlyUnread&&!query?'Нет непрочитанных чатов.':'Ничего не найдено.';}
  appContext.$('chatFilterCount').textContent=query||onlyUnread?'Показано '+count+' из '+rows.length:'';
 };
 filter.oninput=apply;unread.onclick=()=>{unread.setAttribute('aria-pressed',String(unread.getAttribute('aria-pressed')!=='true'));apply();};apply();
}
async function chat(ticket,peer){return conversation(ticket,{peer});}
async function chatGroupsView(ticket){return chat(ticket,'');}
async function groupView(ticket,id){return conversation(ticket,{group:id});}

async function conversation(ticket,room){
 const isGroup=!!room.group,id=room.group||room.peer;
 const prefix=isGroup?'/chat/groups/'+encodeURIComponent(id):'/chat/thread';
 const endpoint=(params={})=>prefix+(isGroup?'?':'?peer='+encodeURIComponent(id)+'&')+new URLSearchParams(params);
 let [people,groups]=await Promise.all([appContext.api('/chat'),appContext.api('/chat/groups')]);if(ticket!==appContext.viewNo)return;
 const active=isGroup?groups.find(item=>item.id===id):people.find(item=>item.id===id);
 const title=active?(isGroup?active.title:active.name):'';
 const welcome=`<div class="chat-welcome"><img src="/stickers/cactus-hello.webp" alt="Кактус Линк машет листом"><div><h2>Давай поговорим</h2></div><span>Личные сообщения видны только участникам разговора.</span></div>`;
 const conversationHead=active?`<div class="chat-conversation-head"><a class="btn chat-back" href="#messages" aria-label="Вернуться к списку чатов">← <span>Чаты</span></a>${chatAvatar(active,isGroup,'chat-head-avatar')}<div class="chat-head-name"><h2>${appContext.esc(title)}</h2><small id="chatPresence" class="chat-presence" aria-live="polite">${isGroup?'Групповой чат':''}</small><small id="chatConnection" class="chat-connection-warning" role="status" hidden></small></div><button type="button" id="chatSearchToggle" aria-label="Поиск по загруженным сообщениям" title="Поиск по загруженным сообщениям" aria-expanded="false"><svg class="chat-action-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg></button>${!isGroup?`<a class="btn" href="#mini-games?game=tic&amp;peer=${encodeURIComponent(active.id)}" title="Пригласить в игру" aria-label="Пригласить в игру">🎮</a>`:''}<button type="button" id="chatManual" aria-label="Обновить чат" title="Обновить">↻</button></div>`:'';
 appContext.layout(`<div class="row between messenger-title"><div><h1>Чаты</h1></div><button id="newChatGroup" type="button">+ Новая группа</button></div><div class="chat-grid ${active?'chat-open':'chat-index'}"><section class="panel contacts" aria-label="Чаты">${chatContactList(people,groups,room.peer,room.group)}</section><section class="panel chat-conversation ${active?'':'chat-conversation-empty'}">${active?`${conversationHead}<div id="chatSearchPanel" class="chat-search-panel" hidden><label class="lab">Поиск в загруженных сообщениях<input id="chatMessageSearch" type="search" placeholder="Текст, стикер или имя файла" autocomplete="off"></label><button type="button" id="chatSearchNext" disabled>Следующее</button><output id="chatSearchStatus" role="status" aria-live="polite"></output></div>${isGroup?'<details id="chatMembers"><summary>Участники</summary><div id="chatMemberList"></div></details>':''}<div id="chatPin" class="chat-pin" hidden></div><button type="button" id="history" hidden>Загрузить предыдущие сообщения</button><div id="chatlog" class="chatlog" aria-label="Сообщения" tabindex="0"></div><p id="chatEmpty" class="chat-empty" hidden>Здесь пока нет сообщений. Напиши первым — или отправь приветственного кактуса.</p><button type="button" id="chatLatest" hidden>↓ К новым сообщениям</button><form id="compose" class="chat-form"><div id="quote" class="chat-pin" hidden><span></span><button id="unquote" type="button" aria-label="Отменить ответ">×</button></div><div id="chatFileSelected" class="chat-file-selection" hidden><span></span><button id="chatFileRemove" type="button" aria-label="Убрать вложение">×</button></div><section id="chatExpressionPicker" class="chat-expression-picker" aria-label="Эмодзи и стикеры" hidden><div class="chat-expression-head"><div role="tablist" aria-label="Тип выражения"><button type="button" id="chatEmojiTab" role="tab">Эмодзи</button><button type="button" id="chatStickerTab" role="tab">Стикеры</button></div><button type="button" id="chatExpressionClose" aria-label="Закрыть">×</button></div><div id="chatEmojiView"><label class="chat-expression-search"><span class="sr-only">Поиск эмодзи</span><input id="chatEmojiSearch" type="search" placeholder="Найти эмодзи…" autocomplete="off"></label><div id="chatEmojiCategories" class="chat-expression-categories" role="tablist" aria-label="Категории эмодзи">${emojiGroups.map((group,index)=>`<button type="button" data-emoji-group="${group.id}" aria-pressed="${index===0}">${appContext.esc(group.title)}</button>`).join('')}</div><div id="chatEmojiGrid" class="chat-emoji-grid"></div></div><div id="chatStickerView" hidden><div id="chatStickerPacks" class="chat-expression-categories" role="tablist" aria-label="Стикерпаки"></div><div id="chatStickerGrid" class="chat-sticker-grid"></div><button type="button" id="chatManagePacks" class="chat-manage-packs">＋ Свои стикерпаки</button></div></section><div class="chat-compose-row"><label class="chat-attach" title="Прикрепить файл"><span aria-hidden="true">＋</span><span class="sr-only">Прикрепить файл</span><input type="file" accept="${accept}"></label><textarea name="message" rows="2" maxlength="2000" placeholder="Сообщение…" aria-label="Сообщение"></textarea><div class="chat-expression-actions"><button type="button" id="chatEmoji" aria-label="Выбрать эмодзи" title="Эмодзи" aria-expanded="false">☺</button><button type="button" id="chatStickers" aria-label="Выбрать стикер" title="Стикеры" aria-expanded="false">✦</button></div><button type="submit" class="primary chat-send"><span>Отправить</span><span aria-hidden="true">→</span></button></div><p id="chatSendStatus" role="status" aria-live="polite"></p></form>`:welcome}</section></div>`);
 appContext.$('newChatGroup').onclick=()=>groupDialog(people);bindChatFilter();bindAvatars();
 let contactStamp=0;
 async function refreshContacts(force=false){
  if(!force&&Date.now()-contactStamp<8000)return;contactStamp=Date.now();
  const [nextPeople,nextGroups]=await Promise.all([appContext.api('/chat'),appContext.api('/chat/groups')]);if(ticket!==appContext.viewNo)return;
  people=nextPeople;groups=nextGroups;appContext.chatBadges?.(people,groups);
  const element=appContext.root.querySelector('.chat-contact-rows'),html=chatRows(people,groups,room.peer,room.group);
  if(element&&element.chatMarkup!==html){element.innerHTML=html;element.chatMarkup=html;bindChatFilter();bindAvatars(element);}
 }
 appContext.chatBadges?.(people,groups);
 if(!active){watchChat(null,()=>refreshContacts(true));return;}
 await drafts.hydrate(appContext.user.id);if(ticket!==appContext.viewNo)return;
 const $=appContext.$,log=$('chatlog'),history=$('history'),form=$('compose'),input=form.querySelector('textarea'),attachment=form.querySelector('input[type=file]'),send=form.querySelector('[type=submit]'),status=$('chatSendStatus'),connection=$('chatConnection'),latestButton=$('chatLatest');
 let loaded=[],previous=null,firstLoad=true,quote=null,edit=null,reading=false,readThrough=0,ackBusy=false,mentionPeople=isGroup?people:[active],lastGroup=null,jumped=false,unseen=0,closed=false,pinSignature,selectedFile=null,sendBusy=false;
 const draftKey=appContext.user.id+':'+(isGroup?'g:':'p:')+id;
 const stickerAttempt=makeSendAttempt(),saved=drafts.get(draftKey);
 const mentions=appContext.wireMentions(input,()=>mentionPeople.filter(person=>person.id!==appContext.user.id));
 const current=()=>ticket===appContext.viewNo&&log.isConnected&&!closed;
 function remember(){if(!current())return;const value=mentions.encode();drafts.set(draftKey,value||quote||edit||selectedFile?{value,quote,edit,selectedFile,label:$('quote').firstElementChild.textContent,attempt:sendAttempt}:null);}
 function showFile(){const box=$('chatFileSelected');box.hidden=!selectedFile;box.firstElementChild.textContent=selectedFile?`${selectedFile.name} · ${Math.ceil(selectedFile.size/1024)} КБ`:'';}
 function setQuote(messageId,label,isEdit=false){quote=isEdit?null:messageId;edit=isEdit?messageId:null;$('quote').hidden=!messageId;$('quote').firstElementChild.textContent=label||'';send.textContent=isEdit?'Сохранить':'Отправить';if(!isEdit)send.innerHTML='<span>Отправить</span><span aria-hidden="true">→</span>';}
 if(saved){mentions.load(saved.value);setQuote(saved.edit||saved.quote,saved.label,!!saved.edit);selectedFile=saved.selectedFile;showFile();}
 const sendAttempt=makeSendAttempt(saved?.attempt);
 const sender=message=>isGroup?message.sender_id:message.sender,body=message=>isGroup?message.content:message.body,when=message=>isGroup?message.sent:message.sent_at;
 const reactionSnapshot=new Map();
 const summary=message=>appContext.plainMentions(body(message)||message.file_name||(message.sticker_id?'Стикер · '+stickerName(message.sticker_id):'')||'');
 function render(message){
  const mine=sender(message)===appContext.user.id,deleted=!!message.deleted_at,recipientRead=isGroup?mentionPeople.some(person=>person.id!==appContext.user.id&&person.last_read_seq>=message.seq):message.read_at;
  const person=isGroup?mentionPeople.find(item=>item.id===sender(message)):active;

  const quoteMarkup=message.reply?`<button type="button" class="chat-reply-preview" ${message.reply_seq?`data-jump="${message.reply_seq}"`:''}>${appContext.mentionHtml(message.reply,appContext.esc)}</button>`:'';
  const avatar=!mine?chatAvatar(person||{name:'Участник'},false,'chat-bubble-avatar'):'';
  const sticker=!deleted&&message.sticker_id?`<button type="button" class="chat-sticker-message" aria-label="${appContext.esc(stickerName(message.sticker_id))}"><img loading="lazy" src="${stickerSource(message.sticker_id)}" alt="${appContext.esc(stickerName(message.sticker_id))}"></button>`:'';
  const reactions=deleted?'':(message.reactions||[]).filter(r=>reactionDefinition(r.emoji)).map(r=>{const label=reactionDefinition(r.emoji).label;return `<button type="button" class="chat-reaction ${r.mine?'chosen':''}" data-reaction="${appContext.esc(r.emoji)}" aria-pressed="${!!r.mine}" aria-label="${label}: ${Number(r.count)}" title="${label}">${reactionIcon(r.emoji)}<span>${Number(r.count)}</span></button>`;}).join('');
  return `<article class="bubble ${mine?'mine':''} ${sticker?'has-sticker':''}" data-msg="${appContext.esc(message.id)}" data-seq="${message.seq}">${avatar}${isGroup&&!mine?`<strong class="chat-sender">${appContext.esc(person?.name||'Участник')}</strong>`:''}${quoteMarkup}${message.forwarded?'<small class="chat-forwarded">Пересланное сообщение</small>':''}<div class="chat-message-text">${deleted?'Сообщение удалено':appContext.mentionHtml(body(message)||'',appContext.esc)}</div>${sticker}${message.file_name&&!deleted?chatMedia(message,isGroup?'/api'+prefix+'/files/'+message.id:'/api/chat/files/'+message.id):''}<footer><time title="${appContext.esc(when(message)||'')}">${stamp(when(message))}</time>${message.edited_at?' · изменено':''}${mine&&!deleted?`<span aria-label="${recipientRead?(isGroup?'Прочитано участником':'Прочитано'):'Отправлено'}" title="${recipientRead?(isGroup?'Прочитано участником':'Прочитано'):'Отправлено'}">${recipientRead?'✓✓':'✓'}</span>`:''}</footer>${reactions?`<div class="chat-reactions">${reactions}</div>`:''}${deleted?'':`<button type="button" class="chat-message-more" aria-label="Действия с сообщением" title="Действия с сообщением">⋯</button>`}</article>`;
 }
 function paint({stick=false,anchor=null,animate=false}={}){
  if(!current())return;
  // Date separators are siblings, never part of a bubble. Keep message nodes stable.
  for(const separator of log.querySelectorAll(':scope > .chat-date-label'))separator.remove();
  reconcileMessages(log,loaded,render);bindAvatars(log);
  let lastDay='',lastMessage=null;const nodes=new Map([...log.children].map(n=>[n.dataset.msg,n]));
  for(const message of loaded){
   const node=nodes.get(message.id);if(!node)continue;
   const date=new Date(when(message)),day=Number.isFinite(+date)?dateDay.format(date):'';
   const sameDay=!!day&&day===lastDay;
   if(day&&!sameDay){const separator=document.createElement('div');separator.className='chat-date-label';separator.textContent=day===dateDay.format(new Date())?'Сегодня':day===dateDay.format(new Date(Date.now()-86400000))?'Вчера':day;separator.title=day;log.insertBefore(separator,node);}
   const gap=lastMessage?+date-+new Date(when(lastMessage)):Infinity;
   node.classList.toggle('chat-grouped',sameDay&&!!lastMessage&&sender(lastMessage)===sender(message)&&gap>=0&&gap<=300000&&!lastMessage.deleted_at&&!message.deleted_at);
   lastDay=day;lastMessage=message;
  }
  $('chatEmpty').hidden=loaded.length>0;history.hidden=!previous;
  if(stick)log.scrollTop=log.scrollHeight;else if(anchor){const node=log.querySelector(`[data-seq="${anchor.seq}"]`);if(node)log.scrollTop+=node.getBoundingClientRect().top-anchor.top;}
  const nextSnapshot=new Map();
  for(const message of loaded){
   const reactions=message.deleted_at?[]:message.reactions||[];nextSnapshot.set(message.id,reactions);
   if(!animate||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches)continue;
   const additions=newReactions(reactionSnapshot.get(message.id),reactions);if(!additions.length)continue;
   const node=nodes.get(message.id);if(!node)continue;
   const bounds=node.getBoundingClientRect(),visible=log.getBoundingClientRect();
   if(bounds.bottom<=visible.top||bounds.top>=visible.bottom)continue;
   for(const chip of node.querySelectorAll('[data-reaction]'))if(additions.includes(chip.dataset.reaction)){
    chip.classList.remove('reaction-arrived');void chip.offsetWidth;chip.classList.add('reaction-arrived');setTimeout(()=>chip.classList.remove('reaction-arrived'),720);
   }
  }
  reactionSnapshot.clear();for(const [key,value] of nextSnapshot)reactionSnapshot.set(key,value);
  latestButton.hidden=!jumped&&!unseen&&nearBottom(log);latestButton.textContent=unseen?`↓ Новые сообщения (${unseen})`:'↓ К новым сообщениям';
 }
 function anchor(){const top=log.getBoundingClientRect().top,node=[...log.children].find(item=>item.dataset.seq&&item.getBoundingClientRect().bottom>top);return node?{seq:node.dataset.seq,top:node.getBoundingClientRect().top}:null;}
 function applyMeta(state){
  if(isGroup){
   lastGroup=state.group;mentionPeople=state.members||[];const list=$('chatMemberList'),editing=state.group?.owner_id===appContext.user.id,contacts=people.filter(person=>!mentionPeople.some(member=>member.id===person.id));
   const html=mentionPeople.map(member=>`<div class="chat-member-row">${chatAvatar(member)}<span>${appContext.esc(member.name)}</span>${editing&&member.id!==appContext.user.id?`<button type="button" data-remove-member="${appContext.esc(member.id)}">Убрать</button>`:''}</div>`).join('')+(editing&&contacts.length?`<form id="addGroupMember"><label class="lab">Добавить участника<select name="employeeId">${appContext.options(contacts.map(person=>[person.id,person.name]))}</select></label><button type="submit">Добавить</button></form>`:'');
   if(list.chatMarkup!==html){list.innerHTML=html;list.chatMarkup=html;bindAvatars(list);appContext.attachForm('addGroupMember',async values=>{await appContext.api(prefix+'/members',{...values,operation:'add'});await refresh();});for(const button of list.querySelectorAll('[data-remove-member]'))button.onclick=appContext.run(button,async()=>{await appContext.api(prefix+'/members',{operation:'remove',employeeId:button.dataset.removeMember});await refresh();});}
  }
  const signature=JSON.stringify(state.pin||null);if(signature!==pinSignature){pinSignature=signature;renderPin($('chatPin'),state.pin,room,refresh,log,jump);}
 }
 async function acknowledge(){
  if(!current()||ackBusy||document.hidden||!document.hasFocus()||!nearBottom(log)||jumped)return;
  const through=loaded.at(-1)?.seq||0;if(through<=readThrough)return;
  const needs=isGroup?through>(lastGroup?.last_read_seq||0):loaded.some(message=>message.recipient===appContext.user.id&&!message.read_at);
  if(needs){ackBusy=true;try{await appContext.api(isGroup?prefix+'/members':'/chat/read',isGroup?{operation:'read',through}:{peer:id,through});readThrough=through;if(current())await refreshContacts(true);}finally{ackBusy=false;}}
 }
 let reactionRefreshPending=false,refreshPending=false;
 function finishRead(){reading=false;if(reactionRefreshPending||refreshPending){reactionRefreshPending=refreshPending=false;if(current())void refresh().catch(error=>appContext.error(error));}}
 async function refresh(){
  if(!current()||document.hidden)return;if(reading){refreshPending=true;return;}reading=true;refreshPending=false;
  try{
   const animate=!firstLoad,atEnd=firstLoad||nearBottom(log),a=anchor(),old=loaded.at(-1)?.seq||0,state=await appContext.api(endpoint());if(!current())return;applyMeta(state);
   if(firstLoad){loaded=state.messages;previous=state.before;firstLoad=false;}
   else if(jumped){unseen=Math.max(unseen,state.messages.filter(message=>message.seq>old).length);if(old){const visible=await appContext.api(endpoint({before:old+1}));if(!current())return;loaded=mergeMessages(loaded,visible.messages);}paint({anchor:a,animate});await refreshContacts();return;}
   else{
    if(old&&state.messages[0]?.seq>old){let after=old;for(let i=0;i<10&&after;i++){const page=await appContext.api(endpoint({after}));if(!current())return;loaded=mergeMessages(loaded,page.messages);after=page.after;}if(after){loaded=state.messages;previous=state.before;status.textContent='Много новых сообщений. Предыдущие доступны через историю.';}}
    loaded=mergeMessages(loaded,state.messages);
    if(a&&Number(a.seq)<(state.messages[0]?.seq||0)){const visible=[...log.children].filter(node=>node.dataset.seq&&node.getBoundingClientRect().top<log.getBoundingClientRect().bottom&&node.getBoundingClientRect().bottom>log.getBoundingClientRect().top),through=Number(visible.at(-1)?.dataset.seq);if(through){const page=await appContext.api(endpoint({before:through+1}));if(!current())return;loaded=mergeMessages(loaded,page.messages);}}
    if(!old)previous=state.before;
    if(!atEnd)unseen+=loaded.filter(message=>message.seq>old&&sender(message)!==appContext.user.id).length;else unseen=0;
   }
   paint({stick:atEnd,anchor:a,animate});await acknowledge();await refreshContacts();
  }finally{finishRead();}
 }
 async function older(){if(!previous||reading)return;reading=true;try{const a=anchor(),state=await appContext.api(endpoint({before:previous}));if(!current())return;loaded=mergeMessages(loaded,state.messages);previous=state.before;paint({anchor:a});}finally{finishRead();}}
 async function jump(seq){
  if(!current()||reading)return;
  let node=log.querySelector(`[data-seq="${seq}"]`);
  if(!node){reading=true;try{const state=await appContext.api(endpoint({before:seq+1}));if(!current())return;loaded=state.messages;previous=state.before;jumped=true;paint();node=log.querySelector(`[data-seq="${seq}"]`);}finally{finishRead();}}
  if(node){log.scrollTop+=node.getBoundingClientRect().top-log.getBoundingClientRect().top-(log.clientHeight-node.offsetHeight)/2;node.classList.add('chat-highlight');setTimeout(()=>node.classList.remove('chat-highlight'),1600);}
 }

 const expression=$('chatExpressionPicker'),emojiGrid=$('chatEmojiGrid'),emojiSearch=$('chatEmojiSearch'),stickerView=$('chatStickerView'),emojiView=$('chatEmojiView');
 let expressionMode='emoji',emojiCategory='smile',catalog=null,catalogLoading=null,activePack='cactus-moods';
 function renderEmoji(){emojiGrid.innerHTML=emojiButtons(emojiCategory,emojiSearch.value,appContext.esc);for(const button of $('chatEmojiCategories').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.emojiGroup===emojiCategory));}
 function setExpressionTab(mode){expressionMode=mode;emojiView.hidden=mode!=='emoji';stickerView.hidden=mode!=='stickers';for(const [key,id] of [['emoji','chatEmojiTab'],['stickers','chatStickerTab']]){$(id).setAttribute('aria-selected',String(mode===key));$(id).classList.toggle('active',mode===key);}$('chatEmoji').setAttribute('aria-expanded',String(!expression.hidden&&mode==='emoji'));$('chatStickers').setAttribute('aria-expanded',String(!expression.hidden&&mode==='stickers'));if(mode==='stickers')void loadCatalog().then(renderStickers).catch(appContext.error);}
 async function openExpression(mode){const show=expression.hidden||expressionMode!==mode;expression.hidden=!show;if(show){setExpressionTab(mode);if(mode==='emoji')renderEmoji();}else{$('chatEmoji').setAttribute('aria-expanded','false');$('chatStickers').setAttribute('aria-expanded','false');}}
 async function loadCatalog(force=false){if(catalog&&!force)return catalog;if(catalogLoading&&!force)return catalogLoading;catalogLoading=appContext.api('/chat/stickers').then(data=>{catalog=data;if(!catalog.packs.some(pack=>pack.id===activePack))activePack=catalog.packs[0]?.id||'';return catalog;}).finally(()=>{catalogLoading=null;});return catalogLoading;}
 function renderStickers(){
  if(!catalog){$('chatStickerGrid').innerHTML='<p class="chat-expression-empty">Загружаем стикеры…</p>';return;}
  const packs=catalog.packs,pack=packs.find(item=>item.id===activePack)||packs[0];if(pack)activePack=pack.id;
  $('chatStickerPacks').innerHTML=packs.map(item=>`<button type="button" data-sticker-pack="${appContext.esc(item.id)}" aria-pressed="${item.id===activePack}" title="${appContext.esc(item.title)}">${appContext.esc(item.title)}</button>`).join('');
  $('chatStickerGrid').innerHTML=pack?.stickers.length?pack.stickers.map(sticker=>`<button type="button" class="chat-sticker-choice" data-send-sticker="${appContext.esc(sticker.id)}" aria-label="Отправить: ${appContext.esc(sticker.label)}" title="${appContext.esc(sticker.label)}"><img loading="lazy" src="${appContext.esc(sticker.url)}" alt="${appContext.esc(sticker.label)}"></button>`).join(''):'<div class="chat-expression-empty"><p>В этом пакете пока пусто.</p><small>Добавь свои изображения через «Свои стикерпаки».</small></div>';
 }
 $('chatEmoji').onclick=()=>openExpression('emoji');$('chatStickers').onclick=()=>openExpression('stickers');$('chatEmojiTab').onclick=()=>setExpressionTab('emoji');$('chatStickerTab').onclick=()=>setExpressionTab('stickers');
 $('chatExpressionClose').onclick=()=>{expression.hidden=true;$('chatEmoji').setAttribute('aria-expanded','false');$('chatStickers').setAttribute('aria-expanded','false');};
 emojiSearch.oninput=renderEmoji;
 $('chatEmojiCategories').onclick=event=>{const button=event.target.closest('[data-emoji-group]');if(!button)return;emojiCategory=button.dataset.emojiGroup;emojiSearch.value='';renderEmoji();};
 $('chatStickerPacks').onclick=event=>{const button=event.target.closest('[data-sticker-pack]');if(!button)return;activePack=button.dataset.stickerPack;renderStickers();};
 expression.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();$('chatExpressionClose').click();(expressionMode==='emoji'?$('chatEmoji'):$('chatStickers')).focus();}});
 emojiGrid.onclick=event=>{const button=event.target.closest('[data-emoji]');if(!button)return;insertAtCursor(input,button.dataset.emoji);remember();};
 $('chatManagePacks').onclick=()=>openPackManager();
 async function sendSticker(stickerId){
  if(!current()||sendBusy)return;if(edit){status.textContent='Заверши редактирование перед отправкой стикера.';return;}
  if(navigator.onLine===false){status.textContent='Нет интернета. Черновик сохранён в этой вкладке.';return;}
  sendBusy=true;expression.classList.add('busy');for(const button of expression.querySelectorAll('button'))button.disabled=true;
  try{
   status.textContent='Отправляем стикер…';
   const payload=await stickerAttempt.prepare(isGroup?{content:'',quote,sticker:stickerId}:{peer:id,message:'',quote,sticker:stickerId},null,appContext.encodeChatFile);
   if(!current())return;await appContext.api(isGroup?prefix+'/messages':'/chat',payload);
   stickerAttempt.reset();setQuote(null,'');remember();expression.hidden=true;status.textContent='Стикер отправлен';firstLoad=firstLoad||jumped||!loaded.length;jumped=false;
   try{await refresh();unseen=0;paint({stick:true});await acknowledge();}catch{if(current())connection.textContent='Стикер отправлен · обновляем историю…';}
  }catch(error){if(current()){status.textContent=error.message||'Не удалось отправить стикер.';remember();}}
  finally{sendBusy=false;if(current()){expression.classList.remove('busy');for(const button of expression.querySelectorAll('button'))button.disabled=false;}}
 }
 $('chatStickerGrid').onclick=event=>{const button=event.target.closest('[data-send-sticker]');if(button)void sendSticker(button.dataset.sendSticker);};

 function openPackManager(){
  const dialog=document.createElement('dialog');dialog.className='panel workspace-dialog chat-pack-dialog';document.body.append(dialog);
  dialog.innerHTML='<div class="chat-pack-loading">Загружаем твои пакеты…</div>';dialog.showModal();
  const close=()=>dialog.close();dialog.onclose=()=>{dialog.remove();renderStickers();};
  async function redraw(){
   let data;try{data=await loadCatalog(true);}catch(error){dialog.innerHTML=`<div class="row between"><h2>Свои стикерпаки</h2><button type="button" data-close>×</button></div><p class="error">${appContext.esc(error.message)}</p>`;dialog.querySelector('[data-close]').onclick=close;return;}
   const own=data.packs.filter(pack=>!pack.builtIn);
   dialog.innerHTML=`<div class="row between"><div><h2>Свои стикерпаки</h2><p>PNG, WebP, GIF или JPEG · до 2 МБ</p></div><button type="button" data-close aria-label="Закрыть">×</button></div><form id="newStickerPack" class="chat-new-pack"><label class="lab">Название нового пакета<input name="title" required maxlength="60" placeholder="Например, Наша бригада"></label><button type="submit" class="primary">Создать</button></form><output class="error" role="status"></output><div class="chat-own-packs">${own.length?own.map(pack=>`<section class="chat-own-pack"><div class="row between"><div><h3>${appContext.esc(pack.title)}</h3><small>${pack.stickers.length} / ${data.limits.stickers}</small></div><button type="button" data-archive-pack="${appContext.esc(pack.id)}">В архив</button></div><div class="chat-own-stickers">${pack.stickers.map(sticker=>`<img src="${appContext.esc(sticker.url)}" alt="${appContext.esc(sticker.label)}" title="${appContext.esc(sticker.label)}">`).join('')||'<p>Добавь первый стикер.</p>'}</div><form data-add-sticker="${appContext.esc(pack.id)}"><label class="lab">Подпись<input name="label" required maxlength="80" placeholder="Что выражает стикер?"></label><label class="lab">Изображение<input name="image" type="file" required accept=".png,.webp,.gif,.jpg,.jpeg"></label><button type="submit">Добавить стикер</button></form></section>`).join(''):'<div class="chat-expression-empty"><p>Здесь появятся твои пакеты.</p><small>Создай пакет для команды, внутренних шуток или рабочих реакций.</small></div>'}</div>`;
   dialog.querySelector('[data-close]').onclick=close;
   dialog.querySelector('#newStickerPack').onsubmit=async event=>{
    event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;
    try{await appContext.api('/chat/stickers/packs',{title:new FormData(form).get('title')});await redraw();}catch(error){dialog.querySelector('output').textContent=error.message;button.disabled=false;}
   };
   for(const button of dialog.querySelectorAll('[data-archive-pack]'))button.onclick=async()=>{if(!confirm('Убрать пакет из панели? Отправленные стикеры останутся в истории.'))return;button.disabled=true;try{await appContext.api(`/chat/stickers/packs/${button.dataset.archivePack}/archive`,{archived:true});await redraw();}catch(error){dialog.querySelector('output').textContent=error.message;button.disabled=false;}};
   for(const form of dialog.querySelectorAll('[data-add-sticker]'))form.onsubmit=async event=>{
    event.preventDefault();const button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;
    try{const values=new FormData(form),file=values.get('image');if(!file?.size)throw Error('Выбери изображение.');if(file.size>2*1024*1024)throw Error('Изображение стикера должно быть не больше 2 МБ.');const uploaded=await appContext.encodeChatFile(file);await appContext.api(`/chat/stickers/packs/${form.dataset.addSticker}/items`,{objectId:uploaded.objectId,label:values.get('label')});await redraw();}
    catch(error){dialog.querySelector('output').textContent=error.message;button.disabled=false;}
   };
  }
  void redraw();
 }

 const searchToggle=$('chatSearchToggle'),searchPanel=$('chatSearchPanel'),searchInput=$('chatMessageSearch'),searchNext=$('chatSearchNext'),searchStatus=$('chatSearchStatus');let searchMatches=[],searchAt=-1;
 const runSearch=(advance=false)=>{
  const term=searchInput.value.trim().toLocaleLowerCase('ru');
  if(!advance||!searchMatches.length){searchMatches=term?loaded.filter(message=>!message.deleted_at&&appContext.plainMentions((body(message)||'')+' '+(message.file_name||'')+' '+(message.sticker_id?stickerName(message.sticker_id):'')).toLocaleLowerCase('ru').includes(term)):[];searchAt=-1;}
  searchNext.disabled=!searchMatches.length;if(!term){searchStatus.textContent='';return;}if(!searchMatches.length){searchStatus.textContent='В загруженных сообщениях не найдено';return;}
  searchAt=advance?(searchAt+1)%searchMatches.length:0;searchStatus.textContent=(searchAt+1)+' / '+searchMatches.length;void jump(searchMatches[searchAt].seq).catch(appContext.error);
 };
 searchToggle.onclick=()=>{searchPanel.hidden=!searchPanel.hidden;searchToggle.setAttribute('aria-expanded',String(!searchPanel.hidden));if(!searchPanel.hidden)searchInput.focus();else{searchInput.value='';searchMatches=[];searchStatus.textContent='';searchNext.disabled=true;}};
 searchInput.oninput=()=>runSearch();searchNext.onclick=()=>runSearch(true);searchInput.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();runSearch(true);}if(event.key==='Escape'){event.preventDefault();searchToggle.click();searchToggle.focus();}};
 appContext.root.querySelector('.chat-conversation').addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLocaleLowerCase()==='f'){event.preventDefault();if(searchPanel.hidden)searchToggle.click();else searchInput.focus();searchInput.select();}});
 let presenceBusy=false;
 async function refreshPresence(){
  if(isGroup||presenceBusy||!current())return;presenceBusy=true;
  try{const state=await appContext.api('/chat/presence?peer='+encodeURIComponent(id));if(!current())return;const label=presenceLabel(state),node=$('chatPresence');node.textContent=label.text;node.classList.toggle('is-online',label.online);}
  catch{if(current()){const node=$('chatPresence');node.textContent='Статус недоступен';node.classList.remove('is-online');}}
  finally{presenceBusy=false;}
 }
 function setConnection(mode){
  if(!current())return;connection.textContent={retry:'Переподключение…',offline:'Нет интернета',denied:'Доступ к чату изменился'}[mode]||'';connection.hidden=!connection.textContent;
  if(mode==='offline'||mode==='denied'){$('chatPresence').textContent='Статус недоступен';$('chatPresence').classList.remove('is-online');}
  if(mode==='denied'){closed=true;form.hidden=true;log.replaceChildren();$('chatPin').hidden=true;$('chatMembers')?.remove();history.hidden=latestButton.hidden=true;drafts.set(draftKey,null);}
 }
 history.onclick=appContext.run(history,older);$('chatManual').onclick=appContext.run($('chatManual'),async()=>{try{await refresh();}catch(error){if([403,404].includes(error.status)){setConnection('denied');appContext.disconnectChat?.();}else throw error;}});
 latestButton.onclick=appContext.run(latestButton,async()=>{if(reading)return;if(jumped){jumped=false;firstLoad=true;await refresh();}unseen=0;paint({stick:true});await acknowledge();});
 log.addEventListener('scroll',()=>{if(!jumped&&nearBottom(log)){unseen=0;latestButton.hidden=true;void acknowledge().catch(()=>{});}else latestButton.hidden=false;},{passive:true});
 log.addEventListener('load',event=>{if(event.target.tagName==='IMG'&&!jumped&&!unseen&&log.scrollHeight-log.clientHeight-log.scrollTop<350)log.scrollTop=log.scrollHeight;},true);
 log.onclick=async event=>{
  const jumpTo=event.target.closest('[data-jump]')?.dataset.jump;if(jumpTo){await jump(Number(jumpTo)).catch(appContext.error);return;}
  const image=event.target.closest('.chat-media img,.chat-sticker-message img');
  if(image){const dialog=document.createElement('dialog');dialog.className='chat-lightbox';dialog.innerHTML=`<button type="button" aria-label="Закрыть">×</button><img alt="${appContext.esc(image.alt)}" src="${appContext.esc(image.getAttribute('src'))}">`;document.body.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();return;}
  const message=loaded.find(item=>item.id===event.target.closest('[data-msg]')?.dataset.msg);if(!message||sendBusy)return;
  const reaction=event.target.closest('[data-reaction]');if(reaction){await applyReaction(message,reaction.dataset.reaction);return;}
  const more=event.target.closest('.chat-message-more');if(more)openMessageMenu(message,more);
 };
 let menu=null,reactionBusy=false;
 async function applyReaction(message,emoji){
  if(reactionBusy||message.deleted_at||!current())return;
  reactionBusy=true;
  try{const value=message.reactions?.some(r=>r.mine&&r.emoji===emoji)?null:emoji;await appContext.api('/chat/action',{...room,id:message.id,action:'reaction',emoji:value});if(!current())return;if(value&&typeof navigator.vibrate==='function'&&matchMedia('(pointer: coarse)').matches&&!matchMedia('(prefers-reduced-motion: reduce)').matches){try{navigator.vibrate(12);}catch{}}if(reading)reactionRefreshPending=true;else await refresh();}
  catch(error){appContext.error(error);}finally{reactionBusy=false;}
 }
 async function performAction(action,message){
  if(!current()||sendBusy)return;
  try{
   if(action==='reply'||action==='edit'){if(action==='edit'&&input.value.trim()&&!confirm('Заменить текущий черновик текстом сообщения?'))return;if(action==='edit')mentions.load(body(message));setQuote(message.id,(action==='reply'?'Ответ: ':'Изменение: ')+summary(message).slice(0,120),action==='edit');remember();input.focus();}
   else if(action==='copy')await copyMessage(body(message),message.file_name);
   else if(action==='forward')await forwardDialog(room,message.id,people,groups);
   else if(action==='delete'){if(confirm('Удалить сообщение?')){await appContext.api(isGroup?'/chat/action':'/chat/delete',isGroup?{...room,id:message.id,action}:{id:message.id});loaded=loaded.map(item=>item.id===message.id?{...item,deleted_at:new Date().toISOString(),body:'',content:'',file_name:null,sticker_id:null}:item);paint({anchor:anchor()});await refresh();}}
   else if(action==='pin'){await appContext.api('/chat/action',{...room,id:message.id,action});await refresh();}
  }catch(error){appContext.error(error);}
 }
 function openMessageMenu(message,element,point){
  if(!current()||!message||message.deleted_at||menu)return;
  const mine=sender(message)===appContext.user.id,canEdit=mine&&!isGroup&&!message.forwarded&&!message.sticker_id;
  const actions=[['reply','Ответить','↩'],...(body(message)||message.file_name?[['copy','Копировать','▢']]:[]),...(canEdit?[['edit','Редактировать','✎']]:[]),['forward','Переслать','↗'],['pin','Закрепить','⌖'],...(mine?[['delete','Удалить','×']]:[])];
  const dialog=document.createElement('dialog');menu=dialog;dialog.className='chat-context-menu';dialog.setAttribute('aria-label','Действия с сообщением');
  dialog.innerHTML=`<div class="chat-context-reactions">${reactionChoices.map(emoji=>{const name=reactionDefinition(emoji).label;return `<button type="button" data-menu-reaction="${emoji}" aria-label="${name}" title="${name}" aria-pressed="${!!message.reactions?.some(r=>r.mine&&r.emoji===emoji)}">${reactionIcon(emoji)}</button>`;}).join('')}</div><div class="chat-context-actions">${actions.map(([action,name,icon])=>`<button type="button" data-menu-action="${action}"><span>${name}</span><span aria-hidden="true">${icon}</span></button>`).join('')}</div>${mine?`<div class="chat-context-receipt">${isGroup?(mentionPeople.some(p=>p.id!==appContext.user.id&&p.last_read_seq>=message.seq)?'Прочитано участником':'Отправлено'):message.read_at?'Прочитано в '+stamp(message.read_at):'Отправлено'}</div>`:''}`;
  document.body.append(dialog);const close=()=>{if(dialog.open)dialog.close();else cleanup();};
  const cleanup=()=>{window.removeEventListener('hashchange',close);window.removeEventListener('resize',close);dialog.remove();if(menu===dialog)menu=null;};
  dialog.addEventListener('close',cleanup,{once:true});window.addEventListener('hashchange',close,{once:true});window.addEventListener('resize',close,{once:true});
  dialog.addEventListener('click',event=>{const action=event.target.closest('[data-menu-action]')?.dataset.menuAction,reaction=event.target.closest('[data-menu-reaction]')?.dataset.menuReaction;if(action||reaction){close();if(action)void performAction(action,message);else void applyReaction(message,reaction);return;}if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();}});
  dialog.showModal();const rect=element.getBoundingClientRect(),width=dialog.offsetWidth,height=dialog.offsetHeight;
  const left=Math.max(8,Math.min(innerWidth-width-8,point?.x??(mine?rect.right-width:rect.left)));
  const below=point?.y??rect.bottom,above=(point?.y??rect.top)-height;
  dialog.style.left=left+'px';dialog.style.top=Math.max(8,Math.min(innerHeight-height-8,below+5+height<=innerHeight-8?below+5:above-5))+'px';
 }
 log.addEventListener('contextmenu',event=>{const node=event.target.closest('[data-msg]'),message=loaded.find(item=>item.id===node?.dataset.msg);if(!message||message.deleted_at||event.target.closest('a,input,textarea,video,audio'))return;event.preventDefault();openMessageMenu(message,node,{x:event.clientX,y:event.clientY});});

 let swipe=null;
 log.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch'||event.isPrimary===false)return;
  const node=event.target.closest('[data-msg]'),message=loaded.find(item=>item.id===node?.dataset.msg);
  if(!node||!message||message.deleted_at||event.target.closest('button,a,summary,input,textarea,video,audio'))return;
  swipe={id:event.pointerId,node,message,x:event.clientX,y:event.clientY,dx:0,dy:0};const press=swipe;press.timer=setTimeout(()=>{if(swipe!==press||!current()||!node.isConnected)return;swipe=null;openMessageMenu(message,node);},480);log.setPointerCapture?.(event.pointerId);
 },{passive:true});
 log.addEventListener('pointermove',event=>{
  if(!swipe||swipe.id!==event.pointerId)return;swipe.dx=event.clientX-swipe.x;swipe.dy=event.clientY-swipe.y;if(Math.abs(swipe.dx)>9||Math.abs(swipe.dy)>9)clearTimeout(swipe.timer);
  if(swipe.dx<=0||Math.abs(swipe.dx)<Math.abs(swipe.dy)){swipe.node.style.removeProperty('--reply-shift');return;}
  event.preventDefault();const shift=Math.min(88,Math.max(0,swipe.dx-8));swipe.node.style.setProperty('--reply-shift',shift+'px');swipe.node.classList.toggle('reply-ready',swipe.dx>=64);
 },{passive:false});
 const finishSwipe=event=>{
  if(!swipe||swipe.id!==event.pointerId)return;const currentSwipe=swipe;clearTimeout(currentSwipe.timer);swipe=null;currentSwipe.node.style.removeProperty('--reply-shift');currentSwipe.node.classList.remove('reply-ready');
  if(event.type==='pointerup'&&currentSwipe.dx>=64&&Math.abs(currentSwipe.dy)<60){setQuote(currentSwipe.message.id,'Ответ: '+summary(currentSwipe.message).slice(0,120));remember();input.focus();}
 };
 log.addEventListener('pointerup',finishSwipe);log.addEventListener('pointercancel',finishSwipe);

 $('unquote').onclick=()=>{setQuote(null,'');remember();};$('chatFileRemove').onclick=()=>{selectedFile=null;attachment.value='';showFile();remember();};
 attachment.onchange=()=>{selectedFile=attachment.files[0]||null;showFile();remember();};
 input.addEventListener('input',remember);
 input.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!expression.hidden){event.preventDefault();$('chatExpressionClose').click();return;}
  if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!event.defaultPrevented){event.preventDefault();form.requestSubmit();}
 });
 form.onsubmit=async event=>{
  event.preventDefault();if(!current()||sendBusy)return;let text;
  try{text=mentions.encode();}catch(error){status.textContent=error.message;return;}
  if(!text.trim()&&!selectedFile){status.textContent='Напиши сообщение или прикрепи файл.';return;}
  if(edit&&selectedFile){status.textContent='При редактировании нельзя добавлять вложение.';return;}
  if(navigator.onLine===false){status.textContent='Нет интернета. Черновик сохранён в этой вкладке.';return;}
  sendBusy=true;send.disabled=true;input.readOnly=true;attachment.disabled=true;$('unquote').disabled=$('chatFileRemove').disabled=true;$('chatEmoji').disabled=$('chatStickers').disabled=true;
  try{
   status.textContent=selectedFile?'Загрузка вложения…':'Отправляем…';
   if(edit){await appContext.api('/chat/edit',{id:edit,message:text});loaded=loaded.map(message=>message.id===edit?{...message,body:text,edited_at:new Date().toISOString()}:message);}
   else{const payload=await sendAttempt.prepare(isGroup?{content:text,quote}:{peer:id,message:text,quote},selectedFile,appContext.encodeChatFile);if(!current())return;status.textContent='Отправляем…';await appContext.api(isGroup?prefix+'/messages':'/chat',payload);}
   if(!current()){if(drafts.get(draftKey)?.attempt===sendAttempt)drafts.set(draftKey,null);return;}
   drafts.set(draftKey,null);mentions.reset();input.value='';selectedFile=null;attachment.value='';showFile();setQuote(null,'');sendAttempt.reset();status.textContent='Отправлено';firstLoad=firstLoad||jumped||!loaded.length;jumped=false;
   try{await refresh();unseen=0;paint({stick:true});await acknowledge();}catch{if(current())connection.textContent='Сообщение отправлено · обновляем историю…';}
  }catch(error){if(current()){status.textContent=error.message||'Не удалось отправить. Повтори отправку.';remember();}}
  finally{sendBusy=false;if(current()){send.disabled=false;input.readOnly=false;attachment.disabled=false;$('unquote').disabled=$('chatFileRemove').disabled=false;$('chatEmoji').disabled=$('chatStickers').disabled=false;}}
 };
 remember();
 try{await refresh();}catch(error){if(current())setConnection([403,404].includes(error.status)?'denied':'retry');}
 if(current()){setConnection(navigator.onLine===false?'offline':'poll');watchChat(room,refresh,setConnection,refreshPresence);}
}

function groupDialog(people){
 const dialog=document.createElement('dialog');dialog.className='panel workspace-dialog';dialog.innerHTML=`<form><h2>Новая группа</h2>${appContext.field('Название','name="title" required maxlength="100"')}<div data-picker-group="multiple">${appContext.pickerMarkup(people,[],'member','Участники группы',appContext.esc)}</div><output class="error"></output><div class="row form-buttons"><button type="button" data-close>Отмена</button><button type="submit" class="primary">Создать группу</button></div></form>`;
 document.body.append(dialog);appContext.bindPeoplePickers(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
 const form=dialog.querySelector('form');form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;try{const data=new FormData(form),members=appContext.picked(form,'member');if(!members.length)throw Error('Выбери хотя бы одного участника.');const group=await appContext.api('/chat/groups',{title:data.get('title'),members});dialog.close();delete appContext.snapshot.chatGroups;location.hash='groups/'+group.id;}catch(error){form.querySelector('output').textContent=error.message;}finally{button.disabled=false;}};dialog.showModal();
}
function chatMedia(message,url){
 const name=appContext.esc(message.file_name),safeUrl=appContext.esc(url),mime=message.file_mime||'';
 return `<div class="chat-media">${mime.startsWith('image/')?`<img loading="lazy" src="${safeUrl}" alt="${name}">`:mime.startsWith('video/')?`<video preload="none" controls playsinline src="${safeUrl}"></video>`:mime.startsWith('audio/')?`<audio preload="none" controls src="${safeUrl}"></audio>`:''}<a class="btn" href="${safeUrl}" download="${name}">${name}</a></div>`;
}
async function copyMessage(text,file){const value=appContext.plainMentions(text||file||'');if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else{const area=document.createElement('textarea');area.value=value;document.body.append(area);area.select();document.execCommand('copy');area.remove();}}
function renderPin(element,pin,room,refresh,log,jump){
 if(!element)return;element.hidden=!pin;if(!pin)return;
 const preview=pin.text||pin.file_name||(pin.sticker_id?'Стикер · '+stickerName(pin.sticker_id):'Вложение');
 element.innerHTML=`<button type="button" class="pin-preview"><small>Закреплённое сообщение</small><strong>${appContext.esc(appContext.plainMentions(preview).slice(0,140))}</strong></button><button type="button" data-unpin>Открепить</button>`;
 element.querySelector('.pin-preview').onclick=()=>{const target=[...log.querySelectorAll('[data-msg]')].find(node=>node.dataset.msg===pin.id);if(target)log.scrollTop+=target.getBoundingClientRect().top-log.getBoundingClientRect().top-(log.clientHeight-target.offsetHeight)/2;else if(pin.seq&&jump)jump(pin.seq).catch(appContext.error);};
 element.querySelector('[data-unpin]').onclick=appContext.run(element.querySelector('[data-unpin]'),async()=>{await appContext.api('/chat/action',{...room,id:pin.id,action:'unpin'});await refresh();});
}
async function forwardDialog(room,id,people,groups){
 const dialog=document.createElement('dialog');dialog.className='panel workspace-dialog';dialog.innerHTML=`<form><h2>Переслать сообщение</h2><label class="lab">Получатель<select name="dest">${appContext.options([...people.map(person=>['p:'+person.id,person.name]),...groups.map(group=>['g:'+group.id,'Группа: '+group.title])])}</select></label><output class="error"></output><div class="row form-buttons"><button type="button" data-close>Отмена</button><button type="submit" class="primary">Переслать</button></div></form>`;
 document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();const form=dialog.querySelector('form');let forwardNonce,forwardDestination;
 form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;try{const value=form.elements.dest.value;if(!value)throw Error('Выбери получателя.');const group=value.startsWith('g:'),dest=value.slice(2);await appContext.api('/chat/action',{...room,id,action:'forward',destination:group?{group:dest}:{peer:dest},nonce:(forwardDestination===value&&forwardNonce?forwardNonce:(forwardDestination=value,forwardNonce=crypto.randomUUID()))});dialog.close();const hash=(group?'groups/':'messages/')+dest;if(location.hash==='#'+hash)await appContext.view();else location.hash=hash;}catch(error){form.querySelector('output').textContent=error.message;}finally{button.disabled=false;}};dialog.showModal();
}
return {watchChat,chat,chatGroupsView,groupView,chatContactList,bindChatFilter,groupDialog,chatMedia,copyMessage,renderPin,forwardDialog,clearChatDrafts:()=>drafts.clear()};
}
