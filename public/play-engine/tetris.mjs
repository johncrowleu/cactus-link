// Pure 10×20 arcade engine; UI and sound are independent.
export const shapes=[[[0,0],[1,0],[2,0],[3,0]],[[0,0],[1,0],[0,1],[1,1]],[[0,0],[1,0],[2,0],[1,1]],[[0,0],[0,1],[1,1],[2,1]],[[2,0],[0,1],[1,1],[2,1]],[[1,0],[2,0],[0,1],[1,1]],[[0,0],[1,0],[1,1],[2,1]]];
export function createTetris(random){
 const s={board:Array(200).fill(0),piece:[],color:0,next:0,x:3,y:0,score:0,lines:0,level:1,done:false,paused:false};let bag=[];
 function take(){if(!bag.length){bag=[1,2,3,4,5,6,7];for(let i=6;i>0;i--){const j=random(i+1);[bag[i],bag[j]]=[bag[j],bag[i]]}}return bag.pop()}
 const fits=(p,x,y)=>p.every(([u,v])=>x+u>=0&&x+u<10&&y+v>=0&&y+v<20&&!s.board[(y+v)*10+x+u]);
 function spawn(){s.color=s.next||take();s.next=take();s.piece=shapes[s.color-1].map(p=>p.slice());s.x=Math.floor((10-(1+Math.max(...s.piece.map(p=>p[0]))))/2);s.y=0;s.done=!fits(s.piece,s.x,s.y)}
 function ghostY(){let y=s.y;if(!s.done)while(fits(s.piece,s.x,y+1))y++;return y}
 function lock(){for(const [u,v] of s.piece)s.board[(s.y+v)*10+s.x+u]=s.color;const rows=[];for(let i=0;i<20;i++){const row=s.board.slice(i*10,i*10+10);if(!row.every(Boolean))rows.push(row)}const n=20-rows.length;s.score+=([0,100,300,500,800][n]||0)*s.level;s.lines+=n;s.level=1+Math.floor(s.lines/10);s.board=[...Array(n*10).fill(0),...rows.flat()];spawn();return n?'line':'drop'}
 function action(a){if(s.done)return null;if(a==='pause'){s.paused=!s.paused;return 'click'}if(s.paused)return null;
 if(a==='left'||a==='right'){const dx=a==='left'?-1:1;if(fits(s.piece,s.x+dx,s.y)){s.x+=dx;return 'move'}return null}
 if(a==='rotate'){if(s.color===2)return null;let p=s.piece.map(([u,v])=>[-v,u]),min=Math.min(...p.map(a=>a[0]));p=p.map(([u,v])=>[u-min,v]);for(const [dx,dy] of [[0,0],[-1,0],[1,0],[-2,0],[2,0],[0,-1],[-1,-1],[1,-1],[0,-2]])if(fits(p,s.x+dx,s.y+dy)){s.piece=p;s.x+=dx;s.y+=dy;return 'rotate'}return null}
 if(a==='hard'){const y=ghostY();s.score+=2*(y-s.y);s.y=y;return lock()}
 if(a==='down'||a==='tick'){if(fits(s.piece,s.x,s.y+1)){s.y++;if(a==='down')s.score++;return a==='down'?'move':null}return lock()}
 return null;
 }
 spawn();return {s,action,ghostY,delay:()=>Math.max(90,650-55*(s.level-1))};
}
