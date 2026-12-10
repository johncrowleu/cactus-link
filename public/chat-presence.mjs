const zone='Asia/Vladivostok';
const day=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:zone});
const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:zone});
export function presenceLabel(state,now=Date.now()){
 const seen=state?.last_seen;
 if(!Number.isSafeInteger(seen)||seen<=0)return {text:'Последний вход неизвестен',online:false};
 const current=Number.isSafeInteger(state.server_now)?state.server_now:now;
 if(state.online&&current>=seen&&current-seen<=150000)return {text:'В сети',online:true};
 const date=day.format(seen),today=day.format(current),yesterday=day.format(current-86400000);
 return {text:'Был(а) в сети '+(date===today?'сегодня':date===yesterday?'вчера':date)+' в '+time.format(seen),online:false};
}
