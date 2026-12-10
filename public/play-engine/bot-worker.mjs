import {chooseBot,seaBot} from './bot.mjs?v=26.12.65';
self.onmessage=({data})=>{try{self.postMessage({move:data.kind==='sea'?seaBot(data.state,data.level):chooseBot(data.kind,data.state,data.level)})}catch(e){self.postMessage({error:e.message})}};
