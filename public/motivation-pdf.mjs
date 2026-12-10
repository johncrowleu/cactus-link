// Lazy, same-origin PDF.js runtime. No PDF or image is retained in the browser.
import {MAX_PDF,MAX_PDF_BASE64,MAX_PAGES,MAX_TEXT} from './motivation-ai-limits.mjs';
// Reassemble the text layer geometrically, not in PDF drawing order. Wide gaps
// become column separators; small gaps inside thousands and words stay spaces.
export function layoutText(items){
 const rows=[];
 for(const a of items.filter(a=>typeof a.str==='string'&&a.str.trim()&&Array.isArray(a.transform)).sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4])){
  const [,,,,x,y]=a.transform,h=Math.abs(a.height||a.transform[3]||10);
  let row=rows.at(-1);if(row&&Math.abs(row.y-y)>Math.max(1.5,Math.min(3,h*.25)))row=null;
  if(!row){row={y,items:[]};rows.push(row);}
  row.items.push({x,w:Math.abs(a.width||0),h,s:a.str.trim()});
 }
 return rows.map(r=>{let end=null,out='';for(const a of r.items.sort((a,b)=>a.x-b.x)){const gap=end===null?0:a.x-end;out+=(end===null?'':gap>Math.max(8,a.h*.85)?' | ':gap>-.5?' ':'')+a.s;end=a.x+a.w;}return out;}).join('\n');
}
export function hasTextLayer(text){return (text.match(/\p{L}/gu)||[]).length>=45&&(text.match(/\d/g)||[]).length>=8&&!text.includes('\ufffd');}
export async function prepareMotivationPDF(file,onProgress=()=>{},load=()=>import('/pdf-runtime-4.10.38/pdf.mjs')){
 if(file.size>MAX_PDF)throw Error('PDF больше 5 МБ.');
 const data=new Uint8Array(await file.arrayBuffer());if(new TextDecoder().decode(data.slice(0,5))!=='%PDF-')throw Error('Нужен корректный PDF.');
 let pdfjs;try{pdfjs=await load();}catch{throw Error('Модуль чтения PDF не загрузился. Обнови LINK и проверь соединение.');}
 pdfjs.GlobalWorkerOptions.workerSrc='/pdf-runtime-4.10.38/pdf.worker.mjs';
 const task=pdfjs.getDocument({data,isEvalSupported:false,enableXfa:false,cMapUrl:'/pdf-runtime-4.10.38/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdf-runtime-4.10.38/standard_fonts/'});
 const pages=[];let imageSize=0,textSize=0;
 try{
  const pdf=await task.promise;if(pdf.numPages<1||pdf.numPages>MAX_PAGES)throw Error(`Поддерживается до ${MAX_PAGES} страниц за один импорт. Раздели PDF.`);
  for(let i=1;i<=pdf.numPages;i++){
   onProgress(`Чтение страницы ${i} из ${pdf.numPages}…`);const page=await pdf.getPage(i);
   try{
    let text='';try{const content=await page.getTextContent();if(content.items.length<=15000)text=layoutText(content.items);}catch{}
    // OCR for sparse/garbled layers; never treat scanner watermarks as text.
    if(hasTextLayer(text)){textSize+=text.length;pages.push({text});}
    else{
     const v=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(3,2000/Math.max(v.width,v.height))});
     const canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
     try{await page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport:view,background:'white'}).promise;
      const image=canvas.toDataURL('image/jpeg',.87);if(!image.startsWith('data:image/jpeg;base64,'))throw Error('Не удалось создать изображение страницы.');
      imageSize+=image.length;pages.push({image});
     }finally{canvas.width=canvas.height=0;}
    }
    if(textSize>MAX_TEXT||imageSize>MAX_PDF_BASE64)throw Error('Документ слишком объёмный после распознавания страниц. Раздели PDF.');
   }finally{page.cleanup();}
  }
  return {kind:'pages',pages};
 }finally{await task.destroy();}
}
