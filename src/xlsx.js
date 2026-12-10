function reportWorkbook(sheets) {
  const enc = new TextEncoder();
  const xml = x => String(x ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const pkg='http://schemas.openxmlformats.org/package/2006';
  const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ss='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const type='application/vnd.openxmlformats-officedocument.spreadsheetml';
  const files={
    '[Content_Types].xml':`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels':`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="${ss}" xmlns:r="${office}"><sheets>${sheets.map(([name],i)=>`<sheet name="${xml(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${pkg}/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${office}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`
  };
  function column(index) {
    let out='';
    for(let n=index+1;n>0;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;
    return out;
  }
  for (const [i,[,rows]] of sheets.entries()) {
    const sheetData=rows.map((row,n)=>`<row r="${n+1}">${row.map((value,c)=>{
      const address=column(c)+(n+1);
      return typeof value==='number'?`<c r="${address}"><v>${value}</v></c>`:`<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join('')}</row>`).join('');
    files['xl/worksheets/sheet'+(i+1)+'.xml']=`<worksheet xmlns="${ss}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen" activePane="bottomLeft"/></sheetView></sheetViews><cols><col min="1" max="1" width="12" customWidth="1"/><col min="2" max="5" width="26" customWidth="1"/><col min="6" max="11" width="17" customWidth="1"/><col min="12" max="12" width="29" customWidth="1"/><col min="13" max="13" width="16" customWidth="1"/></cols><sheetData>${sheetData}</sheetData></worksheet>`;
  }
  const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n>>>0;});
  const crc=data=>{let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
  const headers=[], directory=[];
  let offset=0, dirBytes=0;
  const header=(length,magic)=>{
    const bytes=new Uint8Array(length), d=new DataView(bytes.buffer);
    d.setUint32(0,magic,true);
    return {bytes,u16:(i,v)=>d.setUint16(i,v,true),u32:(i,v)=>d.setUint32(i,v,true)};
  };
  for (const [name,value] of Object.entries(files)) {
    const path=enc.encode(name), content=enc.encode(value), sum=crc(content);
    const local=header(30,0x04034b50);
    local.u16(4,20); local.u16(12,33); local.u32(14,sum); local.u32(18,content.length); local.u32(22,content.length); local.u16(26,path.length);
    headers.push(local.bytes,path,content);
    const central=header(46,0x02014b50);
    central.u16(4,20); central.u16(6,20); central.u16(14,33); central.u32(16,sum); central.u32(20,content.length); central.u32(24,content.length); central.u16(28,path.length); central.u32(42,offset);
    directory.push(central.bytes,path);
    offset+=30+path.length+content.length; dirBytes+=46+path.length;
  }
  const end=header(22,0x06054b50);
  end.u16(8,directory.length/2); end.u16(10,directory.length/2); end.u32(12,dirBytes); end.u32(16,offset);
  const data=new Uint8Array(offset+dirBytes+22);
  let cursor=0;for(const chunk of [...headers,...directory,end.bytes]){data.set(chunk,cursor);cursor+=chunk.length;}
  return data;
}
export {reportWorkbook};
