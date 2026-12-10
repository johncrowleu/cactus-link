function submissionsBySlot(rows) { return Object.fromEntries(rows.map(s => [s.slot,JSON.parse(s.payload)])); }
function pooledProductKey(item){return JSON.stringify([item.name,item.variant,...(item.address?[item.address]:[])].map(x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru')));}
function extraKey(item) {
  const word=(item.name+'\u001f'+item.variant+(item.address?'\u001f'+item.address:'')).normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
  return 'external_'+Array.from(word,letter=>letter.codePointAt(0).toString(16)).join('_');
}
function extraTotals(submission) {
  const entries=new Map();
  for(const item of submission?.extras??[]){
    const id=extraKey(item), current=entries.get(id);
    if(current){current.total+=item.total;continue;}
    entries.set(id,{...item,id});
  }
  return entries;
}
function outsideItems(submitted,slot) {
  const [first,second,checked] = ['first','second','check'].map(key=>extraTotals(submitted[key]));
  const keys=new Map(slot==='check'?[...first,...second]:[...first,...second,...checked]);
  return [...keys].map(([id,item])=>({
    id,name:item.name,variant:item.variant,address:item.address||'',sku:'',expected:0,outside:true,
    first:first.get(id)?.total??0,second:second.get(id)?.total??0,
    checked:submitted.check?(submitted.check.counts[id]?.total??0)+(checked.get(id)?.total??0):undefined
  })).filter(item=>slot==='check'||item.checked>0);
}
function checkTargets(positions, submitted, stage, ruleset) {
  if(!['check','arb'].includes(stage))return positions;
  const outside=ruleset>=2?outsideItems(submitted,stage):[];
  if (stage==='check') return [...positions.filter(p=>{
    const a=submitted.first.counts[p.id].total, b=submitted.second.counts[p.id].total;
    return a!==b || a!==p.expected;
  }),...outside];
  return [...positions.filter(p=>submitted.check.counts[p.id] && submitted.check.counts[p.id].total!==p.expected),...outside];
}
function nativeFinal(positions,rounds){
 const out=[];
 for(const p of positions){const a=rounds.first?.counts[p.id]?.total,b=rounds.second?.counts[p.id]?.total,c=rounds.check?.counts[p.id]?.total,d=rounds.arb?.counts[p.id]?.total;if(a==null||b==null)return null;
 const needs=a!==p.expected||b!==p.expected;if(needs&&c==null)return null;if(c!=null&&c!==p.expected&&d==null)return null;
 out.push([p.id,p.name,p.variant,p.expected,a,b,c??null,d??null,d??c??a,0,p.address||'']);}
 const extras=['first','second','check','arb'].map(slot=>extraTotals(rounds[slot]));const keys=new Map(extras.flatMap(x=>[...x]));
 for(const [id,p] of keys){const a=extras[0].get(id)?.total??0,b=extras[1].get(id)?.total??0,c=rounds.check?.counts[id]?.total??extras[2].get(id)?.total??null,d=rounds.arb?.counts[id]?.total??extras[3].get(id)?.total??null;if((a||b)&&c==null)return null;if(c>0&&d==null)return null;out.push([id,p.name,p.variant,0,a,b,c,d,d??c??0,1,p.address||'']);}
 return out;
}

export {submissionsBySlot,pooledProductKey,extraKey,extraTotals,outsideItems,checkTargets,nativeFinal};
