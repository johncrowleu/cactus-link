// Exact rational arithmetic, no eval. Supports decimal comma and normal operator precedence.
export function arithmetic(raw){
 let s=String(raw??'').trim().replace(/[−–]/g,'-').replace(/[×хХ]/g,'*').replace(/÷/g,'/').replace(/,/g,'.').replace(/[\s\u00a0\u202f]/g,'');
 if(!s||s.length>100||!/^\d+(?:\.\d{1,12})?(?:[+*/-]\d+(?:\.\d{1,12})?)*$/.test(s))return null;
 const tokens=s.match(/\d+(?:\.\d+)?|[+*/-]/g), gcd=(a,b)=>{a=a<0n?-a:a;b=b<0n?-b:b;while(b){[a,b]=[b,a%b]}return a||1n;};
 const rat=(a,b)=>{if(!b)throw Error('division');if(b<0n){a=-a;b=-b;}const g=gcd(a,b);a/=g;b/=g;if(a.toString().length>160||b.toString().length>160)throw Error('range');return [a,b];};
 const num=x=>{const [a,b='']=x.split('.');return rat(BigInt(a+b),10n**BigInt(b.length));};
 const add=(a,b,sign=1n)=>rat(a[0]*b[1]+sign*b[0]*a[1],a[1]*b[1]);
 try{let term=num(tokens[0]),sum=[0n,1n],sign=1n;for(let i=1;i<tokens.length;i+=2){const op=tokens[i],v=num(tokens[i+1]);if(op==='*')term=rat(term[0]*v[0],term[1]*v[1]);else if(op==='/')term=rat(term[0]*v[1],term[1]*v[0]);else{sum=add(sum,term,sign);sign=op==='+'?1n:-1n;term=v;}}const [n,d]=add(sum,term,sign);const value=Number(n)/Number(d);if(!Number.isFinite(value)||Math.abs(value)>1e12)return null;return {value,scaled(places){const k=10n**BigInt(places),x=n*k;return x%d===0n&&Number.isSafeInteger(Number(x/d))?Number(x/d):null;}};}catch{return null;}
}
