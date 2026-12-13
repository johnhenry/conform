// Evaluate the value and derivative together. At a tie use the first branch.
const domain=message=>{throw Object.assign(new Error(message),{code:'domain'});};
const unresolved=()=>{throw Object.assign(new Error('Local solve did not converge. Try another starting point or constrain the branch.'),{code:'unresolved'});};
const dual=(node,point)=>{
 if(!node.op){
  const value=Object.entries(node.terms).reduce((v,[k,n])=>v+n*point[k],node.constant);
  return {value,terms:node.terms};
 }
 const args=node.args.map(arg=>dual(arg,point)),[a,b,c]=args.map(d=>d.value);
 const combine=(value,weights)=>{
  if(!Number.isFinite(value))domain('Nonfinite nonlinear expression');
  const terms={};
  weights.forEach((w,i)=>{
   for(const [key,n] of Object.entries(args[i].terms))terms[key]=(terms[key]??0)+n*w;
  });
  if(!Object.values(terms).every(Number.isFinite))domain('Nonfinite derivative');
  return {value,terms};
 };
 switch(node.op){
  case 'add':return combine(a+b,[1,1]);
  case 'multiply':
   // A zero square has no first derivative. Seed its positive branch with a unit secant.
   if(a===0&&b===0&&JSON.stringify(node.args[0])===JSON.stringify(node.args[1]))return combine(0,[1,0]);
   return combine(a*b,[b,a]);
  case 'divide':
   if(!b)domain('Cannot divide by zero');
   return combine(a/b,[1/b,-a/(b*b)]);
  case 'sqrt':
   if(a<0)domain('Square root requires a nonnegative value');
   return combine(Math.sqrt(a),[0.5/Math.sqrt(Math.max(a,1e-10))]);
  case 'abs':return combine(Math.abs(a),[a<0?-1:1]);
  case 'min':return args.reduce((x,y)=>x.value<=y.value?x:y);
  case 'max':return args.reduce((x,y)=>x.value>=y.value?x:y);
  case 'clamp':
   if(b>c)domain('Minimum exceeds maximum');
   return a<b?args[1]:a>c?args[2]:args[0];
  case 'hypot':{
   const norm=Math.hypot(...args.map(d=>d.value));
   return combine(norm,args.map((d,i)=>norm?d.value/norm:Number(i===0)));
  }
  default:throw new TypeError('Unknown operation');
 }
};
const tangent=(e,point)=>{
 if(!e.tree)return e;
 const {value,terms}=dual(e.tree,point);
 const constant=Object.entries(terms).reduce((v,[k,n])=>v-point[k]*n,value);
 return {terms,constant};
};
const solve=(draft,edit,lock,linear)=>{
 if(draft.rules.length>64)throw new TypeError('Use at most 64 rule groups');
 const active=draft.rules.filter(r=>!r.disabled);
 const expressions=active.flatMap(r=>r.total?[...r.expressions,r.total]:r.expressions);
 if(!expressions.some(e=>e.tree)&&!edit?.some(([e])=>e.tree))return linear(draft,edit,lock);
 if(Object.keys(draft.values).length>32)throw new TypeError('Use at most 32 variables for nonlinear models');
 let point=draft.values;
 const step=(at,locked)=>{
  const map=e=>tangent(e,at);
  const rules=active.map(r=>({...r,expressions:r.expressions.map(map),...(r.total?{total:map(r.total)}:{})}));
  try{
   return linear({...draft,values:locked?at:draft.values,rules},edit?.map(([e,v])=>[map(e),v]),locked).values;
  }catch(error){
   if(error.code==='domain')throw error;
   unresolved();
  }
 };
 for(let i=0;i<40;i++){
  const next=step(point,lock);
  if(lock||Object.keys(next).every(k=>Math.abs(point[k]-next[k])<=1e-8)){
   // Lock the candidate and rebuild at its exact position to check required rows.
   step(next,true);
   for(const rule of active){
    const values=rule.expressions.map(e=>dual(e.tree??e,next).value);
    const [a,b]=values;
    if(!values.every(Number.isFinite))domain('Nonfinite result');
    if(rule.type==='distribute'){
     const amount=dual(rule.total.tree??rule.total,next).value;
     if(Math.abs(values.reduce((x,y)=>x+y,0)-amount)>1e-6||
        values.some((x,i)=>x<rule.min[i]-1e-6||(rule.max&&x>rule.max[i]+1e-6)))unresolved();
    }else if(rule.strength==='required'){
     const error=rule.type==='atLeast'?b-a:rule.type==='atMost'?a-b:Math.max(...values.map(v=>Math.abs(v-a)));
     if(error>1e-6)unresolved();
    }
   }
   return {...draft,values:next};
  }
  point=next;
 }
 unresolved();
};

/** Explicit local solver for small scalar systems.
 * @example createModel({values:{width:4,height:3,area:12},solver:nonlinear()})
 */
export const nonlinear=()=>Object.freeze({kind:'nonlinear',solve,value:(e,point)=>dual(e.tree??e,point).value});
