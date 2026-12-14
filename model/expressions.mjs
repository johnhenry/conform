import {problem} from './outcome.mjs';
const expressions=new WeakMap(),descriptors=new WeakMap(),facades=new WeakMap();
export const finite=value=>{if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e6)throw new TypeError('Use finite numbers with magnitude ≤1000000');return value;};
const mergeOwner=(a,b)=>{if(a&&b&&a!==b)throw new TypeError('References belong to different layouts');return a||b;};
export const read=value=>typeof value==='number'?{constant:finite(value),terms:{},refs:[],owner:null}:expressions.get(value)??(()=>{throw new TypeError('Expected a property reference, expression, or number');})();
export const expression=data=>{
 const result=Object.freeze({
  negated:fixed(()=>result.times(-1)),
  squared:fixed(()=>result.times(result)),
  sqrt:fixed(()=>operation('sqrt',[result])),
  abs:fixed(()=>operation('abs',[result])),
  minus:fixed(value=>result.plus(expression(read(value)).times(-1))),
  dividedBy:fixed(value=>{
   if(typeof value!=='number')return operation('divide',[result,value]);
   if(finite(value)===0)throw new TypeError('Cannot divide by zero');
   return result.times(1/value);
  }),
  plus:fixed(value=>{
   const other=read(value),owner=mergeOwner(data.owner,other.owner);
   if(data.tree||other.tree)return operation('add',[result,value]);
   const terms={...data.terms};
   for(const [key,n]of Object.entries(other.terms))terms[key]=finite((terms[key]??0)+n);
   return expression({constant:finite(data.constant+other.constant),terms,refs:[...data.refs,...other.refs],owner});
  }),
  times:fixed(value=>{
   if(typeof value!=='number'||data.tree)return operation('multiply',[result,value]);
   finite(value);
   return expression({...data,constant:finite(data.constant*value),terms:Object.fromEntries(Object.entries(data.terms).map(([key,n])=>[key,finite(n*value)]))});
  })
 });
 expressions.set(result,data);return result;
};
export const operation=(op,values)=>{
 const args=values.map(read),owner=args.reduce((o,v)=>mergeOwner(o,v.owner),null);
 if(!owner){
  const numbers=args.map(a=>a.constant),[x,lo,hi]=numbers;
  if(op==='clamp'&&lo>hi)throw new TypeError('Minimum exceeds maximum');
  const value=({multiply:()=>x*lo,divide:()=>x/lo,add:()=>x+lo,min:()=>Math.min(...numbers),max:()=>Math.max(...numbers),hypot:()=>Math.hypot(...numbers),clamp:()=>Math.min(hi,Math.max(lo,x)),sqrt:()=>Math.sqrt(x),abs:()=>Math.abs(x)})[op]();
  return expression(read(value));
 }
 if(!owner.solver)throw new TypeError('Use createModel with solver: nonlinear() for this operation');
 const tree={op,args:args.map(({tree,constant,terms})=>tree??{constant,terms})};
 const size=1+args.reduce((s,a)=>s+(a.size??1),0),depth=1+Math.max(...args.map(a=>a.depth??0));
 if(size>256||depth>32)throw new TypeError('Expression exceeds nonlinear limits');
 return expression({tree,size,depth,owner,constant:0,terms:Object.assign({},...args.map(a=>a.terms)),refs:args.flatMap(a=>a.refs)});
};
export const property=(owner,token,id,field)=>expression({constant:0,terms:{[`${id}.${field}`]:1},refs:[{owner,token,id}],owner});
export const boxReference=(owner,token,id)=>{
 const p=Object.fromEntries(['x','y','width','height'].map(field=>[field,property(owner,token,id,field)]));
 const result=Object.freeze({...p,left:p.x,top:p.y,right:p.x.plus(p.width),bottom:p.y.plus(p.height),centerX:p.x.plus(p.width.times(.5)),centerY:p.y.plus(p.height.times(.5))});facades.set(result,{owner,token,id});return result;
};
export const facadeInfo=value=>facades.get(value);
// Fixed signatures include the optional final parameter in fn.length. Keep defaults
// inside the helper so JavaScript cannot silently discard an extra rule or value.
export const fixed=fn=>(...args)=>{
 if(args.length>fn.length)throw new TypeError('Unexpected extra argument. Pass collections as one array and options last.');
 return fn(...args);
};

export const ruleOptions=(options={},extra=[])=>{
 const keys=['strength','weight','name',...extra];
 if(!options||Object.getPrototypeOf(options)!==Object.prototype||descriptors.has(options)||
    Reflect.ownKeys(options).some(key=>!keys.includes(key))){
  throw new TypeError('Expected a final options object with only '+keys.join(', '));
 }
 return options;
};
const preference=(options,defaultStrength='required')=>{
 const {name,strength=defaultStrength,weight=1}=ruleOptions(options);
 if(!['required','strong','medium','weak'].includes(strength)||finite(weight)<=0)throw new TypeError('Invalid strength or weight');
 if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>128))throw new TypeError('Invalid rule name');
 return {strength,weight,...(name===undefined?{}:{name})};
};
const descriptor=data=>{const result=Object.freeze({});descriptors.set(result,data);return result;};
const constraint=(type,a,b,options)=>{const first=read(a),second=read(b);mergeOwner(first.owner,second.owner);return descriptor({type,expressions:[first,second],...preference(options)});};
/** Declare an affine equality without solving.
 * @example layout.add(equal(b.left, a.right.plus(24)));
 */
export const equal=fixed((a,b,options)=>constraint('equal',a,b,options));
export const atLeast=fixed((a,b,options)=>constraint('atLeast',a,b,options));
export const atMost=fixed((a,b,options)=>constraint('atMost',a,b,options));
const list=values=>{if(!Array.isArray(values)||values.length<2||values.length>16)throw new TypeError('Use 2–16 expressions');const entries=Array.from(values,read);entries.reduce((owner,e)=>mergeOwner(owner,e.owner),null);if(new Set(entries.map(e=>JSON.stringify(e.tree??[e.constant,Object.entries(e.terms).sort()]))).size!==entries.length)throw new TypeError('Use distinct expressions');return entries;};
/** Require all expressions to have the same value.
 * @example layout.add(share([photo.right, caption.right]));
 */
export const share=fixed((values,options)=>descriptor({type:'share',expressions:list(values),...preference(options)}));
/** Allocate a total; sum and bounds are required, ratios are preferences.
 * @example layout.add(distribute([a.width,b.width], {total:600,min:80,ratio:[2,1]}));
 */
export const distribute=fixed((values,options)=>{
 const {total,min=0,max,name,ratio=values?.map(()=>1),strength='medium',weight=1}=ruleOptions(options,['total','min','max','ratio']);
 const entries=list(values),totalExpr=read(total);entries.forEach(e=>mergeOwner(e.owner,totalExpr.owner));
 const limits=(value,label)=>{const items=Array.isArray(value)?[...value]:entries.map(()=>value);if(items.length!==entries.length||items.some(n=>finite(n)<0))throw new TypeError(`Invalid ${label}`);return items;};
 const minimum=limits(min,'minimums'),maximum=max===undefined?null:limits(max,'maximums');
 if(maximum?.some((n,i)=>n<minimum[i]))throw new TypeError('Maximum must be at least minimum');
 if(!Array.isArray(ratio)||ratio.length!==entries.length||Array.from(ratio).some(n=>finite(n)<.01||n>100))throw new TypeError('Use one ratio per expression, between .01 and 100');
 if(strength==='required')throw new TypeError('Distribution ratio strength must be a preference');
 return descriptor({type:'distribute',expressions:entries,total:totalExpr,min:minimum,max:maximum,ratio:[...ratio],...preference({name,strength,weight})});
});
/** Attach add-time checks to a rule: each `{low, high, message}` asks that `low <= high` holds for the model's current values
 * when a required rule is added or replaced, and rejects it with a conflict (reason `infeasible`) when it does not.
 * `message` is a string; `{low}` and `{high}` stand for the two values. A check is data, so a portable rule carries it
 * and the pure core runs the same check. The stored rule (the snapshot) never holds it.
 */
export const checked=(rule,checks)=>{const data=readDescriptor(rule);return descriptor({...data,checks:[...(data.checks??[]),...checks]});};
const say=(message,low,high)=>message.replaceAll('{low}',String(low)).replaceAll('{high}',String(high));
export const enforceChecks=(rules,valueOf)=>{
 for(const rule of rules){
  const {checks,strength}=readDescriptor(rule);
  if(!checks||strength!=='required')continue;
  for(const {low,high,message} of checks){
   const small=valueOf(low),large=valueOf(high);
   if(small>large+1e-6)throw problem('infeasible',say(message,small,large));
  }
 }
};
/** The checks of one portable rule as data: `{low, high}` are affine `{constant, terms}`, `message` the template. `check` serializes an expression. */
export const portableChecks=(rule,check)=>{
 const {checks,strength}=readDescriptor(rule);
 return checks&&strength==='required'?{checks:checks.map(({low,high,message})=>({low:check(low),high:check(high),message}))}:{};
};
/** Run the checks a portable rule carries against a value reader (`path -> number`). Returns the failure message or null. */
export const failedCheck=(checks,valueOf)=>{
 for(const {low,high,message} of checks){
  const read=({constant,terms})=>Object.entries(terms).reduce((total,[key,n])=>total+n*valueOf(key),constant);
  const small=read(low),large=read(high);
  if(small>large+1e-6)return say(message,small,large);
 }
 return null;
};
export const readDescriptor=value=>descriptors.get(value)??(()=>{throw new TypeError('Expected a constraint, share, or distribute descriptor');})();

/** Sum affine values. @example sum([a.width,b.width,24]) */
export const sum=fixed(values=>{if(!Array.isArray(values))throw new TypeError('Provide an array');let result=expression(read(0));for(const value of values)result=result.plus(value);return result;});

// Flatten bounded groups before serialization, preserving one atomic mutation and handle.
export const flattenRules=groups=>{
 const result=[],active=new Set();let visited=0;
 const visit=(value,depth)=>{
  if(++visited>4096||depth>32)throw problem('limit-exceeded','Rule groups exceed supported nesting or size');
  if(Array.isArray(value)){
   if(active.has(value))throw new TypeError('Cyclic rule group');
   active.add(value);for(const item of value)visit(item,depth+1);active.delete(value);
  }else{readDescriptor(value);result.push(value);if(result.length>64)throw problem('limit-exceeded','Use at most 64 rule groups');}
 };
 visit(groups,0);if(!result.length)throw new TypeError('Provide at least one rule');return result;
};

/**
 * Apply soft preferences to a rule or a mix of rules and nested groups.
 * @example prefer(equal(x, 10), equal(y, 20), { strength: 'medium' })
 * @example prefer([between(x, 0, 10), equal(y, 5)])
 */
export const prefer=(...groups)=>{
 // Rule descriptors are opaque frozen objects. Check identity before treating
 // the trailing object as settings, even when it has no enumerable keys.
 const last=groups.at(-1);
 const options=groups.length>1&&!Array.isArray(last)&&!descriptors.has(last)?groups.pop():undefined;
 const settings=preference(options,'weak');
 if(settings.strength==='required')throw new TypeError('Use a soft strength');
 const rules=flattenRules(groups).map(item=>{
  const rule=readDescriptor(item);
  return descriptor({...rule,...settings,weight:options?.weight??rule.weight});
 });
 return groups.length===1&&!Array.isArray(groups[0])?rules[0]:rules;
};
const requireValue=(ok,msg)=>{if(!ok)throw new TypeError(msg);};
const fields=['x','y','width','height'];
export const descriptorFromRule=(layout,rule)=>{
 let count=0;
 const restore=(node,depth=0)=>{
  requireValue(node&&depth<=32&&++count<=256,'Invalid expression tree');
  if(!node.op)return affine(node);
  const arity={add:2,multiply:2,divide:2,sqrt:1,abs:1,min:0,max:0,hypot:0,clamp:3};
  requireValue(Object.hasOwn(arity,node.op)&&Array.isArray(node.args)&&node.args.length>0&&node.args.length<=256&&(!arity[node.op]||arity[node.op]===node.args.length),'Invalid operation');
  return operation(node.op,node.args.map(n=>restore(n,depth+1)));
 };
 const convert=e=>{count=0;return e?.tree?restore(e.tree):affine(e);};
 const affine=e=>{requireValue(e&&e.terms&&typeof e.terms==='object'&&!Array.isArray(e.terms),'Invalid expression');let result=expression({constant:finite(e.constant),terms:{},refs:[],owner:null});for(const [key,n]of Object.entries(e.terms)){if(!layout.container){result=result.plus(layout.variable(key).times(finite(n)));continue;}const parts=key.split('.');requireValue(parts.length===2&&fields.includes(parts[1]),'Invalid property');const ref=parts[0]==='$root'?layout.container:layout.object(parts[0]);result=result.plus(ref[parts[1]].times(finite(n)));}return result;};
 requireValue(Array.isArray(rule.expressions),'Invalid expressions');const expr=rule.expressions.map(convert),options={name:rule.name,strength:rule.strength,weight:rule.weight};
 if(rule.type==='share')return share(expr,options);
 if(rule.type==='distribute')return distribute(expr,{...options,total:convert(rule.total),min:rule.min,max:rule.max??undefined,ratio:rule.ratio});
 requireValue(['equal','atLeast','atMost'].includes(rule.type)&&expr.length===2,'Invalid constraint');return {equal,atLeast,atMost}[rule.type](...expr,options);
};
