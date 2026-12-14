import {lifecycle,importRules} from './lifecycle.mjs';
import {historySettings} from './history.mjs';
import {PORTABLE,RAISE} from './internal.mjs';
import {codeOf,categoryOf,problem,sameState} from './outcome.mjs';
import {descriptorFromRule} from './expressions.mjs';
import {createBackend,normalizeRow} from './backend.mjs';
import {enforceChecks,portableChecks,read,flattenRules,readDescriptor,expression,finite} from './expressions.mjs';
const clone=value=>structuredClone(value);
const flatten=(value,prefix='',output={})=>{
 if(!value||Object.getPrototypeOf(value)!==Object.prototype||!Object.keys(value).length)throw new TypeError('Use a nonempty plain object of numeric values');
 for(const [key,item]of Object.entries(value)){
  if(!/^[a-z][a-zA-Z0-9_]{0,31}$/.test(key)||['constructor','prototype'].includes(key))throw new TypeError('Invalid variable path segment');
  const path=prefix?`${prefix}.${key}`:key;
  if(path.split('.').length>8)throw new TypeError('Use at most eight path segments');
  if(typeof item==='number')output[path]=finite(item);else flatten(item,path,output);
 }
 if(Object.keys(output).length>128)throw new TypeError('Use at most 128 variables');return output;
};
const expand=flat=>{const result={};for(const [path,value]of Object.entries(flat)){const parts=path.split('.');let target=result;for(const key of parts.slice(0,-1))target=target[key]??={};target[parts.at(-1)]=value;}return result;};
const combine=(a,b,factor=-1)=>{const terms={...a.terms};for(const [key,n]of Object.entries(b.terms))terms[key]=(terms[key]??0)+factor*n;return {constant:a.constant+factor*b.constant,terms};};
const scaled=(e,n)=>({constant:e.constant*n,terms:Object.fromEntries(Object.entries(e.terms).map(([k,v])=>[k,v*n]))});
const number=n=>({constant:n,terms:{}});
/** Create a model of owned scalar variables, including nested paths.
 * @example const model=createModel({values:{spacing:{small:8,large:24}}});
 * model.add(equal(model.variable('spacing.large'),model.variable('spacing.small').times(3)));
 */
export const createModel=options=>createScalarModel(options);
// Domain validation runs before any mutation becomes visible, including gesture previews.
export const createScalarModel=({values,bounds={},solver,history:historyOption},validate=()=>{},resolveObject,{saved,gamut,from=createModel.from,sequence:floor=0}={})=>{
 if(solver!==undefined&&(solver?.kind!=='nonlinear'||typeof solver.solve!=='function'||typeof solver.value!=='function'))throw new TypeError('Invalid solver');
 const history=historySettings(historyOption),trace={},owner={solver},token={},refs=new Map(),past=[],future=[];
 let state={values:flatten(values),rules:[]},sequence=0,gesture;
 const limits=clone(bounds);
 for(const [path,range]of Object.entries(limits)){
  if(!Object.hasOwn(state.values,path)||!range||Object.keys(range).some(key=>!['min','max'].includes(key)))throw new TypeError('Unknown variable or invalid bounds');
  if(range.min!==undefined)finite(range.min);if(range.max!==undefined)finite(range.max);
  if(range.min!==undefined&&range.max!==undefined&&range.min>range.max)throw new TypeError('Minimum exceeds maximum');
 }
 const check=value=>{const data=read(value);if(data.owner&&data.owner!==owner)throw problem('foreign-reference','Reference belongs to another model');for(const path of Object.keys(data.terms))if(!Object.hasOwn(state.values,path))throw problem('unknown-target','Unknown variable');return {constant:data.constant,terms:{...data.terms},...(data.tree?{tree:data.tree}:{})};};
 const variable=path=>{if(typeof path!=='string'||!Object.hasOwn(state.values,path))throw problem('unknown-target','Unknown variable path');if(!refs.has(path))refs.set(path,expression({constant:0,terms:{[path]:1},refs:[{owner,token,id:path}],owner}));return refs.get(path);};
 const serialize=rule=>{const {expressions,total,checks,...rest}=readDescriptor(rule);void checks;return {...clone(rest),expressions:expressions.map(e=>check(expression(e))),...(total?{total:check(expression(total))}:{})};};
 const solve=(draft,edit,lock=false)=>solver?solver.solve(draft,edit,lock,linear):linear(draft,edit,lock);
 let skipped;
 const linear=(draft,edit,lock=false)=>{
  if(draft.rules.length>64)throw problem('limit-exceeded','Use at most 64 rule groups');
  const rows=[],add=(a,b,operator='==',strength='required',weight=1)=>{rows.push(normalizeRow(combine(a,b),operator,strength,weight));};
  for(const [path,range]of Object.entries(limits)){if(path===skipped)continue;const e=check(variable(path));if(range.min!==undefined)add(e,number(range.min),'>=');if(range.max!==undefined)add(e,number(range.max),'<=');}
  for(const rule of draft.rules){if(rule.disabled)continue;const e=rule.expressions;
   if(rule.type==='share')e.slice(1).forEach(item=>add(item,e[0],'==',rule.strength,rule.weight));
   else if(rule.type==='distribute'){
    add(e.reduce((a,b)=>combine(a,b,1),number(0)),rule.total);
    e.forEach((item,i)=>{add(item,number(rule.min[i]),'>=');if(rule.max)add(item,number(rule.max[i]),'<=');if(i)add(scaled(item,1/rule.ratio[i]),scaled(e[i-1],1/rule.ratio[i-1]),'==',rule.strength,rule.weight);});
   }else add(e[0],e[1],{equal:'==',atLeast:'>=',atMost:'<='}[rule.type],rule.strength,rule.weight);
  }
  if(edit)for(const [expression,target]of edit)add(expression,number(target),'==','strong');
  for(const [path,n]of Object.entries(draft.values))add(check(variable(path)),number(n),'==',lock?'required':'value-stay');
  const backend=createBackend({tiers:['strong','medium','weak','value-stay','stay']});let solved;
  try{solved=backend.solve({names:Object.keys(draft.values),normalized:rows});}finally{backend.dispose();}
  Object.values(solved).forEach(finite);
  // The residual check runs on what the solver returned. Snapping moves a value by at most 1e-6, and a large coefficient would turn that into a residual above the tolerance and reject an edit the solver satisfied.
  for(const r of rows.filter(r=>r.strength==='required')){const residual=r.constant+r.terms.reduce((v,[k,n])=>v+n*solved[k],0);if((r.operator==='=='?Math.abs(residual):r.operator==='>='?-residual:residual)>1e-6)throw Object.assign(new Error('Required constraints exceeded numerical tolerance'),{code:'conflict'});}
  // Solver noise can leave a value a hair outside its own bound (an alpha of 1.0000000000000284). Snap it back so the accepted state always passes its own snapshot validation.
  for(const [path,range]of Object.entries(limits)){if(path===skipped)continue;const v=solved[path];if(range.min!==undefined&&v<range.min&&range.min-v<=1e-6)solved[path]=range.min;else if(range.max!==undefined&&v>range.max&&v-range.max<=1e-6)solved[path]=range.max;}
  validate(expand(solved));return {...draft,values:solved};
 };
 const result=extra=>({ok:true,values:expand(state.values),...extra});
 const failure=e=>({ok:false,outcome:'rejected',reason:codeOf(e),category:categoryOf(codeOf(e)),message:e.message,values:expand(state.values)});
 const idle=()=>{if(gesture)throw new Error('Commit or cancel the active gesture first');};
 const remember=before=>{if(history.on&&!sameState(before,state)){past.push(before);if(past.length>history.limit)past.shift();future.length=0;}};
 const attempt=(change,edit,record=true)=>{const before=clone(state);trace.conflict=undefined;let draft;try{draft=clone(state);change(draft);state=solve(draft,edit);if(edit)trace.last={draft,edits:edit};if(record)remember(before);return result();}catch(e){state=before;if(e.code==='conflict'&&draft)trace.conflict={draft:clone(draft),edits:edit};return failure(e);}};
 const ids=handle=>{const selected=typeof handle==='string'?[handle]:handle?.ids;if(!Array.isArray(selected)||!selected.length||selected.some(id=>!state.rules.some(r=>r.id===id)))throw problem('unknown-rule','Unknown rule handle');return selected;};
 const resolveTarget=target=>{
  if(typeof target==='string'&&Object.hasOwn(state.values,target))return {scalar:variable(target)};
  if(typeof target==='string'&&!resolveObject)throw problem('unknown-target','Unknown variable path');
  try{check(target);return {scalar:target};}catch(error){if(!resolveObject)throw error;return {properties:resolveObject(target)};}
 };
 const update=(target,value,record=true,resolved=false)=>{try{
  const ref=resolved?target:resolveTarget(target);let edits;
  if(ref.scalar!==undefined){if(typeof value!=='number')throw new TypeError('Scalar edits require a number');edits=[[check(ref.scalar),finite(value)]];}
  else{
   if(!value||Object.getPrototypeOf(value)!==Object.prototype||!Object.keys(value).length||Object.keys(value).some(key=>!Object.hasOwn(ref.properties,key)))throw new TypeError('Provide a nonempty patch of known channels');
   edits=Object.entries(value).map(([key,n])=>[check(ref.properties[key]),finite(n)]);
  }
  return attempt(()=>{},edits,record);
 }catch(e){return failure(e);}};
 const freezeTree=node=>{
  if(!Object.isFrozen(node)){Object.values(node).forEach(freezeTree);Object.freeze(node);}
  return node;
 };
 let tree;
 const api={
  get refs(){
   if(!tree)tree=freezeTree(expand(Object.fromEntries(Object.keys(state.values).map(path=>[path,variable(path)]))));
   return tree;
  },
  variable,value:target=>{const e=check(typeof target==='string'?variable(target):target);if(e.tree)return solver.value(e,state.values);return e.constant+Object.entries(e.terms).reduce((n,[k,c])=>n+c*state.values[k],0);},
  get values(){return expand(state.values);},get snapshot(){return {version:1,...(solver?{solver:solver.kind}:{}),...(gamut?{kind:'palette',gamut}:{kind:'scalars'}),values:expand(state.values),bounds:clone(limits),rules:clone(state.rules)};},get canUndo(){return !!past.length;},get canRedo(){return !!future.length;},
  add:(...rules)=>{idle();try{if(!rules.length)throw new TypeError('Provide at least one rule');const flat=flattenRules(rules);enforceChecks(flat,api.value);let next=sequence;const added=flat.map(rule=>({...serialize(rule),id:`r${++next}`})),answer=attempt(d=>d.rules.push(...added));if(!answer.ok)return answer;sequence=next;return {...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})};}catch(e){return failure(e);}},
  remove:handle=>{idle();try{const selected=ids(handle);return attempt(d=>{d.rules=d.rules.filter(r=>!selected.includes(r.id));});}catch(e){return failure(e);}},
  replace:(handle,...rules)=>{idle();try{const selected=ids(handle);if(!rules.length)throw new TypeError('Provide replacement rules');const flat=flattenRules(rules);enforceChecks(flat,api.value);let next=sequence;const added=flat.map(rule=>({...serialize(rule),id:`r${++next}`})),answer=attempt(d=>{d.rules=[...d.rules.filter(r=>!selected.includes(r.id)),...added];});if(!answer.ok)return answer;sequence=next;return {...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})};}catch(e){return failure(e);}},
  edit:(target,value,...rest)=>{idle();return rest.length&&rest[0]!==undefined?failure(new TypeError('Only layouts take edit options')):update(target,value);},
  undo:()=>{idle();if(past.length){future.push(clone(state));state=past.pop();}return result();},redo:()=>{idle();if(future.length){past.push(clone(state));state=future.pop();}return result();},
  beginEdit:(target,options)=>{idle();if(options!==undefined)throw new TypeError('Only layouts take edit options');const ref=resolveTarget(target);const before=clone(state),active={};gesture=active;const ensure=()=>{if(gesture!==active)throw new Error('Gesture is closed');};return {update:(value,override)=>{ensure();return override!==undefined?failure(new TypeError('Only layouts take edit options')):update(ref,value,false,true);},commit:()=>{ensure();gesture=undefined;remember(before);return result();},cancel:()=>{ensure();gesture=undefined;state=before;return result();}};},
 };
 Object.defineProperty(api,PORTABLE,{value:groups=>flattenRules(groups).map(d=>({...serialize(d),...portableChecks(d,check)}))});
 Object.defineProperty(api,RAISE,{value:n=>{if(Number.isInteger(n)&&n>sequence)sequence=n;}});
 if(saved){
  state.rules=importRules(api,saved.rules,serialize,descriptorFromRule);
  sequence=Math.max(floor,...state.rules.map(r=>Number(r.id.slice(1))));
 }
 state=solve(state,null,!!saved);
 const replay=(draft,edits,e,skip)=>{
  skipped=skip;
  try{
   const solved=solve(draft,edits);
   if(e.tree)return solver.value(e,solved.values);
   return e.constant+Object.entries(e.terms).reduce((v,[path,n])=>v+n*solved.values[path],0);
  }finally{skipped=undefined;}
 };
 const builtins=()=>Object.entries(limits).map(([path,range])=>({key:path,info:{kind:'bound',path,...range}}));
 const feasible=(draft,skip)=>{skipped=skip;try{linear(draft,null,false);return true;}catch(error){return error.code!=='conflict';}finally{skipped=undefined;}};
 return lifecycle(api,{builtins,feasible,capture:()=>clone(state),restore:s=>{state=clone(s);},past,future,remember,idle,attempt,result,trace,replay,evaluate:e=>e.tree?solver.value(e,state.values):api.value(expression(e)),from:snapshot=>from(snapshot,{solver,history:historyOption}),history,flat:()=>({...state.values})});
};
createModel.from=(saved,{solver,history,sequence}={})=>{
 if(saved?.version!==1||saved.kind!=='scalars'||!saved.bounds)throw new TypeError('Invalid scalar snapshot');
 if(saved.solver!==solver?.kind)throw new TypeError("Provide the matching solver to restore this snapshot");
 return createScalarModel({...saved,solver,history},undefined,undefined,{saved,sequence});
};

/** Create a numeric model directly from its initial values.
 * @example const model = constrain({ width: 100, height: 50 });
 * model.add(equal(model.refs.width, model.refs.height.times(2)));
 */
export const constrain=(values,options={})=>{
 if(!options||Object.getPrototypeOf(options)!==Object.prototype||
    Object.keys(options).some(key=>key!=='bounds'&&key!=='solver'&&key!=='history')){
  throw new TypeError('Expected optional bounds, solver and history settings');
 }
 return createModel({...options,values});
};
constrain.from=createModel.from;
