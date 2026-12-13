import {read} from './expressions.mjs';

/** Report direct dependencies, including suspended rules, using unscaled residuals.
 * @example model.inspect(model.refs.duration)
 */
export const inspection=(api,target,evaluate)=>{
 const value=api.value(target);
 const data=read(typeof target==='string'?api.variable(target):target);
 const keys=new Set(Object.keys(data.terms));
 const touches=e=>Object.keys(e.terms).some(k=>keys.has(k));
 const constraints=api.snapshot.rules.filter(r=>r.expressions.some(touches)||(r.total&&touches(r.total))).map(rule=>{
  if(rule.disabled)return {...rule,satisfied:null,active:false,residual:null};
  const values=rule.expressions.map(evaluate);
  const [a,b]=values;
  let residual,active;
  switch(rule.type){
   case 'atLeast':residual=Math.max(0,b-a);active=a<=b+1e-6;break;
   case 'atMost':residual=Math.max(0,a-b);active=a>=b-1e-6;break;
   case 'distribute':{
    const errors=[Math.abs(values.reduce((x,y)=>x+y,0)-evaluate(rule.total))];
    values.forEach((v,i)=>{
     errors.push(rule.min[i]-v);
     if(rule.max)errors.push(v-rule.max[i]);
     if(i)errors.push(Math.abs(v/rule.ratio[i]-values[i-1]/rule.ratio[i-1]));
    });
    residual=Math.max(...errors);break;
   }
   default:residual=Math.max(...values.map(v=>Math.abs(v-a)));
  }
  return {...rule,residual,active:active??true,satisfied:residual<=1e-6};
 });
 return {value,constraints};
};
