function reportWorkbook(sheets) {
  const enc = new TextEncoder();
  const xml = x => String(x ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const pkg='http://schemas.openxmlformats.org/package/2006';
  const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ss='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const type='application/vnd.openxmlformats-officedocument.spreadsheetml';
  const files={
    '[Content_Types].xml':`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels':`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="${ss}" xmlns:r="${office}"><sheets>${sheets.map(([name],i)=>`<sheet name="${xml(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${pkg}/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${office}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length+1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`
  };
  function column(index) {
    let out='';
    for(let n=index+1;n>0;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;
    return out;
  }
  files['xl/styles.xml']=`<styleSheet xmlns="${ss}"><fonts count="3"><font><sz val="11"/><color rgb="FF183A38"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF516B68"/><name val="Calibri"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1D5147"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F4EF"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F3F4"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9EDE5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD8E5E1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1" applyFill="1" applyFont="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyAlignment="1" applyBorder="1" applyFill="1" applyFont="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyAlignment="1" applyBorder="1" applyFill="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="4" fontId="0" fillId="3" borderId="1" xfId="0" applyAlignment="1" applyNumberFormat="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf><xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1" applyNumberFormat="1" applyBorder="1"><alignment vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  for (const [i,[name,rows]] of sheets.entries()) {
    const motivation=name==='Мотивация',guide=name==='Инструкция',count=rows.reduce((m,r)=>Math.max(m,r.length),1);
    const newMotivation=motivation&&rows[0]?.[6]==='Единица измерения';
    const widths=motivation?(newMotivation?[31,32,29,20,16,32,20,30,18,18,23,20]:[31,32,30,22,17,31,22,24,38,20]):guide?[32,94]:Array.from({length:count},(_,c)=>Math.max(15,Math.min(45,Math.max(...rows.slice(0,150).map(r=>String(r[c]??'').length+3),12))));
    const sheetData=rows.map((row,n)=>`<row r="${n+1}" ht="${n===0?34:guide?50:23}" customHeight="1">${row.map((value,c)=>{
      const address=column(c)+(n+1),numeric=typeof value==='number',style=n===0?1:motivation&&c<2?2:motivation&&(newMotivation?[3,10]:[3,7]).includes(c)?(n%2?5:6):(n%2?3:4);
      return numeric?`<c r="${address}" s="${style}"><v>${value}</v></c>`:`<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const validation=motivation?`<dataValidations count="2"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Выбери значение" error="Используй список" sqref="C2:C20001"><formula1>"По норме часов,Фиксированный оклад,Почасовая ставка"</formula1></dataValidation><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Выбери значение" error="Используй список" sqref="${newMotivation?'H2:H20001':'I2:I2401'}"><formula1>"KPI · оплата за единицу,${newMotivation?'KPI · ступени за весь объём,KPI · прогрессивные ступени,Премия · диапазон,':''}Премия · при достижении цели,Старый режим · пропорционально цели"</formula1></dataValidation></dataValidations>`:'';
    files['xl/worksheets/sheet'+(i+1)+'.xml']=`<worksheet xmlns="${ss}"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" state="frozen" activePane="bottomLeft"/></sheetView></sheetViews><cols>${widths.map((w,c)=>`<col min="${c+1}" max="${c+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetData}</sheetData>${!guide&&rows.length>1?`<autoFilter ref="A1:${column(count-1)}${rows.length}"/>`:''}${validation}</worksheet>`;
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
