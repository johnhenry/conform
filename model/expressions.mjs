const expressions=new WeakMap(),descriptors=new WeakMap(),facades=new WeakMap();
export const finite=value=>{if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e6)throw new TypeError('Use finite numbers with magnitude ≤1000000');return value;};
const mergeOwner=(a,b)=>{if(a&&b&&a!==b)throw new TypeError('References belong to different layouts');return a||b;};
export const read=value=>typeof value==='number'?{constant:finite(value),terms:{},refs:[],owner:null}:expressions.get(value)??(()=>{throw new TypeError('Expected a property reference, expression, or number');})();
export const expression=data=>{
 const result=Object.freeze({minus:value=>result.plus(expression(read(value)).times(-1)),dividedBy:value=>{finite(value);if(value===0)throw new TypeError('Cannot divide by zero');return result.times(1/value);},plus:value=>{const other=read(value),owner=mergeOwner(data.owner,other.owner),terms={...data.terms};for(const [key,n]of Object.entries(other.terms))terms[key]=finite((terms[key]??0)+n);return expression({constant:finite(data.constant+other.constant),terms,refs:[...data.refs,...other.refs],owner});},times:value=>{finite(value);return expression({...data,constant:finite(data.constant*value),terms:Object.fromEntries(Object.entries(data.terms).map(([key,n])=>[key,finite(n*value)]))});}});
 expressions.set(result,data);return result;
};
export const property=(owner,token,id,field)=>expression({constant:0,terms:{[`${id}.${field}`]:1},refs:[{owner,token,id}],owner});
export const boxReference=(owner,token,id)=>{
 const p=Object.fromEntries(['x','y','width','height'].map(field=>[field,property(owner,token,id,field)]));
 const result=Object.freeze({...p,left:p.x,top:p.y,right:p.x.plus(p.width),bottom:p.y.plus(p.height),centerX:p.x.plus(p.width.times(.5)),centerY:p.y.plus(p.height.times(.5))});facades.set(result,{owner,token,id});return result;
};
export const facadeInfo=value=>facades.get(value);
const preference=(options={})=>{if(!options||Object.getPrototypeOf(options)!==Object.prototype||Object.keys(options).some(key=>!['strength','weight','name'].includes(key)))throw new TypeError('Use a preference options object with strength and weight');const {name,strength='required',weight=1}=options;if(!['required','strong','medium','weak'].includes(strength)||finite(weight)<=0)throw new TypeError('Invalid strength or weight');if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>128))throw new TypeError('Invalid rule name');return {strength,weight,...(name===undefined?{}:{name})};};
const descriptor=data=>{const result=Object.freeze({});descriptors.set(result,data);return result;};
const constraint=(type,a,b,options)=>{const first=read(a),second=read(b);mergeOwner(first.owner,second.owner);return descriptor({type,expressions:[first,second],...preference(options)});};
/** Declare an affine equality without solving.
 * @example layout.add(equal(b.left, a.right.plus(24)));
 */
export const equal=(a,b,options)=>constraint('equal',a,b,options);
export const atLeast=(a,b,options)=>constraint('atLeast',a,b,options);
export const atMost=(a,b,options)=>constraint('atMost',a,b,options);
const list=values=>{if(!Array.isArray(values)||values.length<2||values.length>16)throw new TypeError('Use 2–16 expressions');const entries=values.map(read);entries.reduce((owner,e)=>mergeOwner(owner,e.owner),null);if(new Set(entries.map(e=>JSON.stringify([e.constant,Object.entries(e.terms).sort()]))).size!==entries.length)throw new TypeError('Use distinct expressions');return entries;};
/** Require all expressions to have the same value.
 * @example layout.add(share([photo.right, caption.right]));
 */
export const share=(values,options)=>descriptor({type:'share',expressions:list(values),...preference(options)});
/** Allocate a total; sum and bounds are required, ratios are preferences.
 * @example layout.add(distribute([a.width,b.width], {total:600,min:80,ratio:[2,1]}));
 */
export const distribute=(values,{total,min=0,max,name,ratio=values?.map(()=>1),strength='medium',weight=1}={})=>{
 const entries=list(values),totalExpr=read(total);entries.forEach(e=>mergeOwner(e.owner,totalExpr.owner));
 const limits=(value,label)=>{const items=Array.isArray(value)?[...value]:entries.map(()=>value);if(items.length!==entries.length||items.some(n=>finite(n)<0))throw new TypeError(`Invalid ${label}`);return items;};
 const minimum=limits(min,'minimums'),maximum=max===undefined?null:limits(max,'maximums');
 if(maximum?.some((n,i)=>n<minimum[i]))throw new TypeError('Maximum must be at least minimum');
 if(!Array.isArray(ratio)||ratio.length!==entries.length||ratio.some(n=>finite(n)<.01||n>100))throw new TypeError('Use one ratio per expression, between .01 and 100');
 if(strength==='required')throw new TypeError('Distribution ratio strength must be a preference');
 return descriptor({type:'distribute',expressions:entries,total:totalExpr,min:minimum,max:maximum,ratio:[...ratio],...preference({name,strength,weight})});
};
export const readDescriptor=value=>descriptors.get(value)??(()=>{throw new TypeError('Expected a constraint, share, or distribute descriptor');})();

/** Sum affine values. @example sum([a.width,b.width,24]) */
export const sum=values=>{if(!Array.isArray(values))throw new TypeError('Provide an array');return values.reduce((total,value)=>total.plus(value),expression(read(0)));};

// Flatten bounded groups before serialization, preserving one atomic mutation and handle.
export const flattenRules=groups=>{
 const result=[],active=new Set();let visited=0;
 const visit=(value,depth)=>{
  if(++visited>4096||depth>32)throw new TypeError('Rule groups exceed supported nesting or size');
  if(Array.isArray(value)){
   if(active.has(value))throw new TypeError('Cyclic rule group');
   active.add(value);for(const item of value)visit(item,depth+1);active.delete(value);
  }else{readDescriptor(value);result.push(value);if(result.length>64)throw new TypeError('Use at most 64 rule groups');}
 };
 visit(groups,0);if(!result.length)throw new TypeError('Provide at least one rule');return result;
};

const requireValue=(ok,msg)=>{if(!ok)throw new TypeError(msg);};
const fields=['x','y','width','height'];
export const descriptorFromRule=(layout,rule)=>{
 const convert=e=>{requireValue(e&&e.terms&&typeof e.terms==='object'&&!Array.isArray(e.terms),'Invalid expression');let result=expression({constant:finite(e.constant),terms:{},refs:[],owner:null});for(const [key,n]of Object.entries(e.terms)){if(!layout.container){result=result.plus(layout.variable(key).times(finite(n)));continue;}const parts=key.split('.');requireValue(parts.length===2&&fields.includes(parts[1]),'Invalid property');const ref=parts[0]==='$root'?layout.container:layout.object(parts[0]);result=result.plus(ref[parts[1]].times(finite(n)));}return result;};
 requireValue(Array.isArray(rule.expressions),'Invalid expressions');const expr=rule.expressions.map(convert),options={name:rule.name,strength:rule.strength,weight:rule.weight};
 if(rule.type==='share')return share(expr,options);
 if(rule.type==='distribute')return distribute(expr,{...options,total:convert(rule.total),min:rule.min,max:rule.max??undefined,ratio:rule.ratio});
 requireValue(['equal','atLeast','atMost'].includes(rule.type)&&expr.length===2,'Invalid constraint');return {equal,atLeast,atMost}[rule.type](...expr,options);
};
