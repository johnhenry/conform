import {fixed,ruleOptions,expression,read,finite,sum,equal,atLeast,atMost,share,operation} from './expressions.mjs';

const array=(values,count=1)=>{
 if(!Array.isArray(values)||values.length<count||Object.keys(values).length!==values.length)throw new TypeError('Expected a dense array of at least '+count+' items');
 return values;
};
const expr=value=>expression(read(value));
const pairwise=(values,rule)=>array(values,2).slice(1).map((v,i)=>rule(expr(values[i]),expr(v),i));
const weightsFor=(values,weights)=>{
 if(array(values).length!==array(weights).length)throw new TypeError('Provide one weight per value');
 return weights.map(finite);
};

/** Project an owned path from every item. @example share(select(items,'size.width')) */
export const select=fixed((items,path)=>{
 if(typeof path!=='string'||!path)throw new TypeError('Provide a property path');
 return array(items).map(item=>path.split('.').reduce((v,key)=>{
  if(!key||v==null||!Object.hasOwn(v,key))throw new TypeError('Unknown property '+path);
  return v[key];
 },item));
});
/** @example average([left,right]) */
export const average=fixed(values=>sum(array(values)).dividedBy(values.length));
/** @example weightedSum([x,y],[2,-1]) */
export const weightedSum=fixed((values,weights)=>sum(weightsFor(values,weights).map((w,i)=>expr(values[i]).times(w))));
/** @example weightedAverage([x,y],[1,3]) */
export const weightedAverage=fixed((values,weights)=>{
 const w=weightsFor(values,weights);
 if(w.some(n=>n<0))throw new TypeError('Average weights must be nonnegative');
 return weightedSum(values,w).dividedBy(w.reduce((a,b)=>a+b,0));
});
/** @example lerp(start,end,0.25) */
export const lerp=fixed((a,b,t)=>weightedSum([a,b],[1-finite(t),t]));
/** @example between(volume,0,100) */
export const between=fixed((value,lo,hi,options)=>[atLeast(value,lo,options),atMost(value,hi,options)]);
/** @example within(x,y,5) */
export const within=fixed((a,b,tolerance,options)=>{
 if(finite(tolerance)<0)throw new TypeError('Tolerance must be nonnegative');
 return between(a,expr(b).minus(tolerance),expr(b).plus(tolerance),options);
});
/** @example ordered(markers,{gap:2}) */
export const ordered=fixed((values,settings)=>{
 const {gap=0,...options}=ruleOptions(settings,['gap']);
 if(finite(gap)<0)throw new TypeError('Minimum gap must be nonnegative');
 return pairwise(values,(a,b)=>atLeast(b,a.plus(gap),options));
});
/** @example spaced(markers,10) */
export const spaced=fixed((values,gap,options)=>pairwise(values,(a,b)=>equal(b,a.plus(gap),options)));
/** @example evenlySpaced([start,middle,end]) */
export const evenlySpaced=fixed((values,options)=>share(pairwise(array(values,3),(a,b)=>b.minus(a)),options));
/** @example proportional([a,b],[1,3]) */
export const proportional=fixed((values,ratios,options)=>{
 const r=weightsFor(values,ratios);
 if(r.some(n=>n<=0))throw new TypeError('Ratios must be positive');
 return pairwise(values,(a,b,i)=>equal(a.times(r[i+1]),b.times(r[i]),options));
});
/** @example mirror(left,right,center) */
export const mirror=fixed((a,b,center,options)=>equal(average([a,b]),center,options));
/** @example total(parts,100) */
export const total=fixed((values,amount,options)=>equal(sum(array(values)),amount,options));
/** @example product([width,height]) */
export const product=fixed(values=>array(values).reduce((a,b)=>typeof b==='number'?a.times(b):!read(a).owner?expr(b).times(read(a).constant):a.times(b),expr(1)));
/** @example min([x,y]) */
export const min=fixed(values=>operation('min',array(values)));
/** @example max([x,y]) */
export const max=fixed(values=>operation('max',array(values)));
/** @example hypot([x,y]) */
export const hypot=fixed(values=>operation('hypot',array(values)));
/** @example clamp(x,0,100) */
export const clamp=fixed((x,lo,hi)=>operation('clamp',[x,lo,hi]));
