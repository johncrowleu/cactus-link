// Fixed local vector assets; no user-controlled SVG and no additional media requests.
const definitions=Object.freeze({
 '👍':{label:'Нравится',motion:'like',path:'<path d="M7 10v11H3V10z M7 19c3 2 6 2 10 2 2 0 3-1 3-3l1-7c0-1-1-2-2-2h-5l1-5c0-3-3-3-4 0L7 10"/>'},
 accepted:{label:'Принято',motion:'check',path:'<circle cx="12" cy="12" r="9"/><path class="reaction-draw" d="m7.5 12 3 3 6-6"/>'},
 '❤️':{label:'Спасибо',motion:'heart',path:'<path d="M20.8 5.5a5.3 5.3 0 0 0-7.5 0L12 6.8l-1.3-1.3a5.3 5.3 0 0 0-7.5 7.5L12 21l8.8-8a5.3 5.3 0 0 0 0-7.5Z"/>'},
 '🔥':{label:'Отлично',motion:'flame',path:'<path d="M12 2c1 6 6 6 7 12a7 7 0 1 1-14 1c0-3 2-6 4-8 0 4 2 4 3 2 1-2 0-5 0-7Z M12 14c-3 3-2 6 1 7 3-1 2-4-1-7Z"/>'},
 important:{label:'Важно',motion:'important',path:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>'},
 seen:{label:'Ознакомлен',motion:'seen',path:'<path d="M2 12s4-6.5 10-6.5 10 6.5 10 6.5-4 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'},
 // Retain legacy reactions with their original meaning, in the same visual language.
 '😂':{label:'Смешно',motion:'like',path:'<circle cx="12" cy="12" r="9"/><path d="m6.5 10 2-1.5 2 1.5m3 0 2-1.5 2 1.5M7.5 13h9a4.5 4.5 0 0 1-9 0Z"/>'},
 '😢':{label:'Грустно',motion:'like',path:'<circle cx="12" cy="12" r="9"/><path d="M8 9h.01m8 0h.01m-8 7q4-4 8 0M17 11l1.5 2.5"/>'},
 '😡':{label:'Злюсь',motion:'important',path:'<circle cx="12" cy="12" r="9"/><path d="m6.5 8 3 2m5 0 3-2M8 15h8"/>'}
});
export const reactionChoices=Object.freeze(['👍','accepted','❤️','🔥','important','seen']);
export const reactionDefinition=key=>Object.hasOwn(definitions,key)?definitions[key]:null;
export function reactionIcon(key){const d=reactionDefinition(key);return d?`<svg class="reaction-icon reaction-${d.motion}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${d.path}</svg>`:'';}
// Compare only previously rendered messages: history and initial load never replay.
export function newReactions(previous,current){
 if(!previous)return [];
 const before=new Map(previous.map(r=>[r.emoji,r]));
 return (current||[]).filter(r=>reactionDefinition(r.emoji)&&Number(r.count)>0&&(Number(r.count)>Number(before.get(r.emoji)?.count||0)||(r.mine&&!before.get(r.emoji)?.mine))).map(r=>r.emoji);
}
