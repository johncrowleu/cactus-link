// Layout for the bundled example HR forms.
// Keep the stored wording and placeholders; no automatic approval or signature.
const header=['Генеральному директору','ООО «ПРИМЕР»','______________________'];
export function companyPaper(doc,fields){
 const lines=String(doc.body_text||'').split(/\r?\n/),kind=doc.kind;
 if(!['vacation','transfer','dayoff','dismissal','advance','position_transfer','hire','memo'].includes(kind)||!header.every((line,i)=>lines[i]===line)||lines[3]!=='от {ДОЛЖНОСТЬ}'||lines[4]!=='{ФИО}')return null;
 const titleIndex=lines.findIndex((s,i)=>i>4&&['Заявление','Служебная записка'].includes(s)),signatureIndex=lines.findIndex((s,i)=>i>titleIndex&&s.startsWith('«___»'));
 if(titleIndex<0||signatureIndex<0||!lines.slice(signatureIndex).some(s=>s.startsWith('Согласовано:')))return null;
 const resolve=s=>s.replace(/\{([А-ЯЁ_]+)\}/g,(_,k)=>fields[k]??'');
 const compact=['dismissal','position_transfer'].includes(kind),margin=compact?{left:85,right:42.5,top:56.7,bottom:56.7}:{left:56.7,right:28.4,top:35,bottom:35};
 return {width:595.28,height:841.89,margin,size:12,header:[...header,'от '+(fields.ДОЛЖНОСТЬ||'______________________'),fields.ФИО||'______________________'],title:lines[titleIndex],body:lines.slice(titleIndex+1,signatureIndex).filter((s,i,a)=>s.trim()||i>0&&i<a.length-1).map(resolve).filter((s,i,a)=>s.trim()||i>0&&i<a.length-1),name:fields.ФИО_КОРОТКОЕ||'________________',compact};
}
const xml=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
const twip=n=>Math.round(n*20);
export function companyWordXml(p){
 const {margin:m,size,width,height}=p,bodyW=width-m.left-m.right,indent=bodyW*.49;
 const r=s=>`<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="${size*2}"/><w:szCs w:val="${size*2}"/></w:rPr><w:t xml:space="preserve">${xml(s)}</w:t></w:r>`;
 const para=(s,{align='left',left=0,before=0,after=0,first=0}={})=>`<w:p><w:pPr><w:spacing w:before="${twip(before)}" w:after="${twip(after)}" w:line="300" w:lineRule="auto"/><w:ind w:left="${twip(left)}" w:firstLine="${twip(first)}"/><w:jc w:val="${align}"/></w:pPr>${r(s)}</w:p>`;
 const tabline=(left,right,at,before=0)=>`<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="${twip(at)}"/></w:tabs><w:spacing w:before="${twip(before)}" w:after="0"/></w:pPr>${r(left)}<w:r><w:tab/></w:r>${r(right)}</w:p>`;
 const content=p.header.map(s=>para(s,{left:indent})).join('')+para(p.title,{align:'center',before:34,after:22})+p.body.map(s=>para(s,{first:s?24:0,after:s?7:2})).join('')+tabline('«___» __________ 20___ г.','______________ /',bodyW*.57,36)+tabline('',p.name,bodyW*.57)+tabline('','(подпись / расшифровка)',bodyW*.57)+para('Согласовано:',{before:26,after:8})+tabline('____________________________','______________',bodyW*.68)+tabline('(ФИО руководителя подразделения)','(подпись)',bodyW*.68);
 return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${content}<w:sectPr><w:pgSz w:w="${twip(width)}" w:h="${twip(height)}"/><w:pgMar w:top="${twip(m.top)}" w:right="${twip(m.right)}" w:bottom="${twip(m.bottom)}" w:left="${twip(m.left)}"/></w:sectPr></w:body></w:document>`;
}
