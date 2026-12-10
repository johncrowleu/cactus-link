// Local-only scanner: four-corner perspective, adaptive paper normalization, JPEG PDF.
export const fullQuad=()=>[[0,0],[1,0],[1,1],[0,1]];
export function validQuad(q){return q.length===4&&q.every(p=>p.length===2&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=1))&&q.every((p,i)=>{const a=q[(i+1)%4],b=q[(i+2)%4];return (a[0]-p[0])*(b[1]-a[1])-(a[1]-p[1])*(b[0]-a[0])>.002;});}
export function detectPaper({data,width:w,height:h}){
 // Conservative bright-paper estimate; retain full photo if confidence is low.
 const gray=(x,y)=>{const i=(y*w+x)*4;return .299*data[i]+.587*data[i+1]+.114*data[i+2];};
 const rows=[],cols=[],corners=[null,null,null,null],scores=[Infinity,-Infinity,-Infinity,Infinity];let n=0;
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){if(gray(x,y)<165||gray(x-1,y)<140||gray(x+1,y)<140||gray(x,y-1)<140||gray(x,y+1)<140)continue;n++;const xx=x/(w-1),yy=y/(h-1),s=[xx+yy,xx-yy,xx+yy,xx-yy];for(let k=0;k<4;k++)if(k===0||k===3?s[k]<scores[k]:s[k]>scores[k]){scores[k]=s[k];corners[k]=[xx,yy];}}
 if(n<w*h*.16||n>w*h*.9||!corners.every(Boolean)||!validQuad(corners))return fullQuad();
 // A small outward allowance avoids cutting off the edge of a signature.
 const center=corners.reduce((a,p)=>[a[0]+p[0]/4,a[1]+p[1]/4],[0,0]);return corners.map(p=>p.map((v,i)=>Math.max(0,Math.min(1,center[i]+(v-center[i])*1.035))));
}
export function projective(q){if(!validQuad(q))throw Error('Уточни четыре угла листа.');const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q,dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3,det=dx1*dy2-dx2*dy1;const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;return(u,v)=>{const z=g*u+h*v+1;return [((x1-x0+g*x1)*u+(x3-x0+h*x3)*v+x0)/z,((y1-y0+g*y1)*u+(y3-y0+h*y3)*v+y0)/z];};}
export function warpPhoto(image,q,max=2200){const {width:w,height:h,data}=image,dist=(a,b)=>Math.hypot((a[0]-b[0])*w,(a[1]-b[1])*h),rawW=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),rawH=Math.max(dist(q[0],q[3]),dist(q[1],q[2])),scale=Math.min(1,max/Math.max(rawW,rawH)),width=Math.max(2,Math.round(rawW*scale)),height=Math.max(2,Math.round(rawH*scale)),out=new Uint8ClampedArray(width*height*4),map=projective(q);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const [u,v]=map(x/(width-1),y/(height-1)),sx=Math.max(0,Math.min(w-1,u*(w-1))),sy=Math.max(0,Math.min(h-1,v*(h-1))),ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy,a=(iy*w+ix)*4,b=(iy*w+Math.min(ix+1,w-1))*4,c=(Math.min(iy+1,h-1)*w+ix)*4,d=(Math.min(iy+1,h-1)*w+Math.min(ix+1,w-1))*4,i=(y*width+x)*4;for(let k=0;k<3;k++)out[i+k]=(data[a+k]*(1-fx)+data[b+k]*fx)*(1-fy)+(data[c+k]*(1-fx)+data[d+k]*fx)*fy;out[i+3]=255;}return{data:out,width,height};}
export function enhanceScan(image,mode='color'){
 if(mode==='original')return image;
 const {data:p,width:w,height:h}=image,step=Math.max(24,Math.round(Math.max(w,h)/30)),gw=Math.ceil(w/step),gh=Math.ceil(h/step),bg=new Float32Array(gw*gh*3);
 // Estimate each channel of the local paper from bright neutral pixels. Interpolation prevents tile seams.
 for(let by=0;by<gh;by++)for(let bx=0;bx<gw;bx++){
  const hist=[new Uint16Array(256),new Uint16Array(256),new Uint16Array(256)];let n=0;
  for(let y=by*step;y<Math.min(h,(by+1)*step);y+=3)for(let x=bx*step;x<Math.min(w,(bx+1)*step);x+=3){const i=(y*w+x)*4;if(Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2])>45)continue;for(let k=0;k<3;k++)hist[k][p[i+k]]++;n++;}
  for(let k=0;k<3;k++){let v=255,sum=0;while(v>0&&(sum+=hist[k][v])<n*.22)v--;bg[(by*gw+bx)*3+k]=n?Math.max(80,v):220;}
 }
 const clamp=x=>Math.max(0,Math.min(255,x));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,xx=Math.max(0,Math.min(gw-1,x/step-.5)),yy=Math.max(0,Math.min(gh-1,y/step-.5)),a=Math.floor(xx),b=Math.floor(yy),u=xx-a,v=yy-b;
  const chroma=Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2]);
  for(let k=0;k<3;k++){const background=(bg[(b*gw+a)*3+k]*(1-u)+bg[(b*gw+Math.min(a+1,gw-1))*3+k]*u)*(1-v)+(bg[(Math.min(b+1,gh-1)*gw+a)*3+k]*(1-u)+bg[(Math.min(b+1,gh-1)*gw+Math.min(a+1,gw-1))*3+k]*u)*v;p[i+k]=clamp(p[i+k]*255/background);}
  const lum=.299*p[i]+.587*p[i+1]+.114*p[i+2];
  if(mode==='mono'){const val=clamp((lum-70)*1.52);p[i]=p[i+1]=p[i+2]=val;}
  else if(chroma<30){const target=clamp((lum-22)*1.12),delta=target-lum;for(let k=0;k<3;k++)p[i+k]=clamp(p[i+k]+delta);}
 }
 return image;
}
export function jpegPdf(pages){if(!pages.length||pages.length>20)throw Error('Добавь от 1 до 20 страниц.');const enc=new TextEncoder(),parts=[],offsets=[0];let length=0;const add=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);length+=b.length;};const obj=(id,body,stream)=>{offsets[id]=length;add(`${id} 0 obj\n${body}`);if(stream){add('\nstream\n');add(stream);add('\nendstream');}add('\nendobj\n');};add('%PDF-1.4\n%CACTUS\n');obj(1,'<< /Type /Catalog /Pages 2 0 R >>');obj(2,`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`);
 pages.forEach(({bytes,width,height},i)=>{if(!(bytes instanceof Uint8Array)||bytes[0]!==255||bytes[1]!==216||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw Error('Некорректная страница.');const id=3+i*3,scale=Math.min(559.28/width,805.89/height),w=width*scale,h=height*scale,cmd=enc.encode(`q ${w.toFixed(3)} 0 0 ${h.toFixed(3)} ${((595.28-w)/2).toFixed(3)} ${((841.89-h)/2).toFixed(3)} cm /Im0 Do Q`);obj(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);obj(id+1,`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`,bytes);obj(id+2,`<< /Length ${cmd.length} >>`,cmd);});const xref=length;add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);for(const off of offsets.slice(1))add(`${String(off).padStart(10,'0')} 00000 n \n`);add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);return new Blob(parts,{type:'application/pdf'});}
