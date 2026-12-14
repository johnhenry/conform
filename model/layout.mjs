import {lifecycle,importRules} from './lifecycle.mjs';
import {historySettings,flatPaths} from './history.mjs';
import {PORTABLE,RAISE} from './internal.mjs';
import {codeOf,categoryOf,problem,edgeTerms,sameState} from './outcome.mjs';
import {descriptorFromRule} from './expressions.mjs';
import {createBackend,normalizeRow} from './backend.mjs';
import {enforceChecks,portableChecks,read,expression,finite,property,boxReference,facadeInfo,flattenRules,readDescriptor,equal,atLeast,atMost,share,distribute} from './expressions.mjs';
const fields=['x','y','width','height'],clone=value=>structuredClone(value);
const validName=name=>typeof name==='string'&&/^[a-z][a-zA-Z0-9_]{0,31}$/.test(name)&&!['container','constructor','prototype'].includes(name);
const requireValue=(condition,message,code)=>{if(!condition)throw code?problem(code,message):new TypeError(message);};
const sum=(...items)=>{const result={constant:0,terms:{}};for(const item of items){result.constant+=item.constant;for(const [key,n]of Object.entries(item.terms))result.terms[key]=(result.terms[key]??0)+n;}return result;};
const scale=(item,n)=>({constant:item.constant*n,terms:Object.fromEntries(Object.entries(item.terms).map(([key,v])=>[key,v*n]))});
const constant=n=>({constant:n,terms:{}});
const field=(id,key)=>({constant:0,terms:{[`${id}.${key}`]:1}});
const dependencies=rule=>new Set([...rule.expressions,...(rule.total?[rule.total]:[])].flatMap(e=>Object.keys(e.terms).map(key=>key.split('.')[0])).filter(id=>id!=='$root'));
const solve=(state,edit,lock=false)=>{
 requireValue(state.nodes.length>=1&&state.nodes.length<=16,'Use 1–16 objects','limit-exceeded');requireValue(state.rules.length<=64,'Use at most 64 rule groups','limit-exceeded');
 requireValue(state.width>0&&state.height>0&&state.width<=10000&&state.height<=10000,'Canvas dimensions must be positive and ≤10000');
 finite(state.width);finite(state.height);finite(state.inset);finite(state.minSize);requireValue(state.inset>=0&&state.minSize>0,'Use nonnegative inset and positive minSize');
 const names=new Set();for(const node of state.nodes){requireValue(validName(node.id)&&!names.has(node.id),'Use unique object names, at most 32 characters; container is reserved');names.add(node.id);fields.forEach(key=>finite(node[key]));}
 const rows=[],add=(a,b,operator='==',strength='required',weight=1)=>{rows.push(normalizeRow(sum(a,scale(b,-1)),operator,strength,weight));};
 add(field('$root','width'),constant(state.width));add(field('$root','height'),constant(state.height));add(field('$root','x'),constant(0));add(field('$root','y'),constant(0));
 for(const n of state.nodes){add(field(n.id,'x'),constant(state.inset),'>=');add(field(n.id,'y'),constant(state.inset),'>=');add(field(n.id,'width'),constant(state.minSize),'>=');add(field(n.id,'height'),constant(state.minSize),'>=');add(sum(field(n.id,'x'),field(n.id,'width')),constant(state.width-state.inset),'<=');add(sum(field(n.id,'y'),field(n.id,'height')),constant(state.height-state.inset),'<=');}
 for(const r of state.rules){if(r.disabled)continue;
  for(const e of [...r.expressions,...(r.total?[r.total]:[])]){finite(e.constant);for(const [key,n]of Object.entries(e.terms)){const [id,prop]=key.split('.');requireValue((id==='$root'||names.has(id))&&fields.includes(prop),'Rule references an absent object or unknown property','unknown-target');finite(n);}}
  if(r.type==='share')for(const e of r.expressions.slice(1))add(e,r.expressions[0],'==',r.strength,r.weight);
  else if(r.type==='distribute'){
   add(sum(...r.expressions),r.total);r.expressions.forEach((e,i)=>{add(e,constant(r.min[i]),'>=');if(r.max)add(e,constant(r.max[i]),'<=');if(i)add(scale(e,1/r.ratio[i]),scale(r.expressions[i-1],1/r.ratio[i-1]),'==',r.strength,r.weight);});
  }else add(r.expressions[0],r.expressions[1],{equal:'==',atLeast:'>=',atMost:'<='}[r.type],r.strength,r.weight);
 }
 // An active edit wins over its edit intent, then medium and weak rules, then size stays. Position stays are the lowest public tier.
 if(edit)for(const [e,target,tier='strong']of edit)add(e,constant(target),'==',tier,1);
 for(const n of state.nodes)for(const key of fields)add(field(n.id,key),constant(n[key]),'==',lock?'required':['width','height'].includes(key)?'size-stay':'position-stay',1);
 requireValue(rows.length<=2048,'Expanded model exceeds 2048 constraints','limit-exceeded');
 const variableNames=[...new Set(rows.flatMap(r=>r.terms.map(([name])=>name)))];
 const backend=createBackend({tiers:['strong','intent','medium','weak','size-stay','position-stay','stay']});let values;
 try{values=backend.solve({names:variableNames,normalized:rows});}finally{backend.dispose();}
 for(const r of rows.filter(r=>r.strength==='required')){const value=r.constant+r.terms.reduce((v,[name,n])=>v+n*values[name],0),error=r.operator==='=='?Math.abs(value):r.operator==='>='?Math.max(0,-value):Math.max(0,value);if(!Number.isFinite(error)||error>1e-6)throw Object.assign(new Error('Required constraints exceeded numerical tolerance'),{code:'conflict'});}
 const nodes=state.nodes.map(n=>({id:n.id,...Object.fromEntries(fields.map(key=>[key,values[`${n.id}.${key}`]]))}));
 nodes.forEach(n=>fields.forEach(key=>finite(n[key])));return {...state,nodes};
};
/** Create an affine geometry model with layout-owned property references.
 * @example const layout=createLayout({bounds:{width:600,height:400},objects:{photo:{x:16,y:16,width:100,height:80}}});
 */
export const createLayout=options=>makeLayout(options);
const makeLayout=({bounds,objects,inset=16,minSize=48,history:historyOption},saved,exact=false,floor=0)=>{
 const history=historySettings(historyOption),trace={},owner={},rootToken={},refs=new WeakMap(),past=[],future=[];let sequence=0,gesture;
 requireValue(objects&&typeof objects==='object'&&!Array.isArray(objects),'Provide named objects');
 let bindings=new Map(Object.entries(objects)),tokens=new Map(Object.keys(objects).map(id=>[id,{}]));
 requireValue(new Set(bindings.values()).size===bindings.size,'Register each original object only once');
 let state=solve({version:2,kind:'layout',width:bounds?.width,height:bounds?.height,inset,minSize,nodes:Object.entries(objects).map(([id,box])=>({...box,id})),rules:[]});
 const values=()=>Object.fromEntries(state.nodes.map(({id,...box})=>[id,box]));
 const result=extra=>({ok:true,values:values(),...extra});
 const capture=()=>({state:clone(state),bindings:new Map(bindings),tokens:new Map(tokens)});
 const restore=entry=>{state=entry.state;bindings=new Map(entry.bindings);tokens=new Map(entry.tokens);};
 const remember=before=>{if(history.on&&!sameState(before.state,state)){past.push(before);if(past.length>history.limit)past.shift();future.length=0;}};
 const idle=()=>{if(gesture)throw new Error('Commit or cancel the active gesture first');};
 const resolve=target=>{
  const info=facadeInfo(target);if(info){requireValue(info.owner===owner&&tokens.get(info.id)===info.token,'Stale or foreign object reference','foreign-reference');return info.id;}
  if(typeof target==='string'){requireValue(bindings.has(target),'Unknown object name','unknown-target');return target;}
  for(const [id,ref]of bindings)if(ref===target)return id;throw problem('unknown-target','Unknown object reference');
 };
 const object=target=>{const id=resolve(target),token=tokens.get(id);if(!refs.has(token))refs.set(token,boxReference(owner,token,id));return refs.get(token);};
 const check=data=>{requireValue(!data.owner||data.owner===owner,'References belong to another layout','foreign-reference');for(const ref of data.refs)requireValue(ref.id==='$root'?ref.token===rootToken:tokens.get(ref.id)===ref.token,'Stale or foreign property reference','foreign-reference');return {constant:data.constant,terms:{...data.terms}};};
 const serialize=descriptor=>{const {expressions,total,checks,...rest}=readDescriptor(descriptor);void checks;return {...clone(rest),expressions:expressions.map(check),...(total?{total:check(total)}:{})};};
 const failure=error=>({ok:false,outcome:'rejected',reason:codeOf(error),category:categoryOf(codeOf(error)),message:error.message,values:values()});
 const attempt=(change,edits,record=true)=>{const before=capture(),draft=clone(state);trace.conflict=undefined;try{change(draft);state=solve(draft,edits);if(edits)trace.last={draft,edits};if(record)remember(before);return result();}catch(error){restore(before);if(error.code==='conflict')trace.conflict={draft:clone(draft),edits};return {...failure(error),...(error.code==='conflict'?{draft:clone(draft)}:{})};}};
 const ANCHORS=['left','right','top','bottom','centerX','centerY','width','height'];
 const anchorTerms={left:{x:1},top:{y:1},width:{width:1},height:{height:1},...edgeTerms};
 const anchorOf=(id,name)=>({constant:0,terms:Object.fromEntries(Object.entries(anchorTerms[name]).map(([key,n])=>[`${id}.${key}`,n]))});
 const anchorValue=(node,name)=>Object.entries(anchorTerms[name]).reduce((v,[key,n])=>v+n*node[key],0);
 const intentOf=options=>{
  if(options===undefined)return undefined;
  requireValue(options&&Object.getPrototypeOf(options)===Object.prototype&&Object.keys(options).every(key=>['preserve','aspect','axis'].includes(key)),'Expected edit options with only preserve, aspect and axis');
  const list=options.preserve===undefined?[]:Array.isArray(options.preserve)?[...options.preserve]:[options.preserve];
  requireValue(list.every(name=>ANCHORS.includes(name)),'preserve accepts left, right, top, bottom, centerX, centerY, width and height');
  requireValue(options.axis===undefined||['x','y'].includes(options.axis),'axis accepts x or y');
  requireValue(options.aspect===undefined||options.aspect===true||(typeof options.aspect==='number'&&Number.isFinite(options.aspect)&&options.aspect>0&&options.aspect<=1e6),'aspect accepts true or a positive width-to-height ratio');
  if(options.axis==='x')list.push('top','height');
  if(options.axis==='y')list.push('left','width');
  const preserve=[...new Set(list)];
  return preserve.length||options.aspect!==undefined?{preserve,aspect:options.aspect,axis:options.axis}:undefined;
 };
 const objectOf=expression=>{
  const ids=new Set(Object.keys(expression.terms).map(key=>key.split('.')[0]));
  requireValue(ids.size===1&&!ids.has('$root'),'Edit options need a target that belongs to one object');
  return [...ids][0];
 };
 // Intent rows are never stored: they are extra rows for one solve, so no snapshot, history entry or later edit can inherit them.
 const intentRows=(id,intent,node)=>[
  ...intent.preserve.map(name=>[anchorOf(id,name),anchorValue(node,name),'intent']),
  ...(intent.aspect===undefined?[]:[[{constant:0,terms:{[`${id}.width`]:1,[`${id}.height`]:-(intent.aspect===true?node.width/node.height:intent.aspect)}},0,'intent']])
 ];
 const intentReport=(id,intent,node)=>[
  ...intent.preserve.map(name=>{const accepted=anchorValue(state.nodes.find(n=>n.id===id),name),preferred=anchorValue(node,name);return {path:`${id}.${name}`,preferred,accepted,honored:Math.abs(accepted-preferred)<=1e-6};}),
  ...(intent.aspect===undefined?[]:(()=>{const now=state.nodes.find(n=>n.id===id),preferred=intent.aspect===true?node.width/node.height:intent.aspect,accepted=now.width/now.height;return [{path:`${id}.aspect`,preferred,accepted,honored:Math.abs(accepted-preferred)<=1e-6}];})())
 ];
 // An axis lock keeps the other axis where it is: those keys never become edits, and the result lists them.
 const OFF_AXIS={x:['y','height'],y:['x','width']};
 const modify=(target,patch,record=true,options,base)=>{
  try{let edits=[],id;const ignored=[];
   const intent=intentOf(options),off=OFF_AXIS[intent?.axis]??[];
   if(typeof patch==='number'){
    const e=check(read(typeof target==='string'?api.variable(target):target)),n=finite(patch);
    if(intent)id=objectOf(e);
    if(Object.keys(e.terms).some(key=>off.includes(key.split('.')[1])))ignored.push({path:label(e)??Object.keys(e.terms).join('+'),requested:n});
    else edits.push([e,n]);
   }else{
    id=resolve(target);requireValue(patch&&Object.keys(patch).length>0&&Object.keys(patch).every(key=>fields.includes(key)),'Use x, y, width, or height in an edit');
    for(const [key,n] of Object.entries(patch)){
     finite(n);
     if(off.includes(key))ignored.push({path:`${id}.${key}`,requested:n});
     else edits.push([field(id,key),n]);
    }
   }
   const node=intent&&(base??state).nodes.find(n=>n.id===id);
   if(intent)edits.push(...intentRows(id,intent,node));
   const answer=attempt(()=>{},edits,record);
   return answer.ok?{...answer,...(intent?{intent:intentReport(id,intent,node)}:{}),...(ignored.length?{ignored}:{})}:answer;
  }catch(error){return failure(error);}
 };
 const api={
  variable:path=>{requireValue(typeof path==='string'&&path.split('.').length===2,'Use object.property');const [id,key]=path.split('.');const ref=id==='container'?api.container:object(id);requireValue(Object.hasOwn(ref,key),'Unknown property');return ref[key];},
  value:target=>{const data=check(read(typeof target==='string'?api.variable(target):target));return data.constant+Object.entries(data.terms).reduce((n,[path,c])=>{const [id,key]=path.split('.');return n+c*(id==='$root'?({x:0,y:0,width:state.width,height:state.height})[key]:values()[id][key]);},0);},
  get refs(){return Object.freeze(Object.fromEntries([...bindings.keys()].map(id=>[id,object(id)])));},
  object,container:boxReference(owner,rootToken,'$root'),
  get values(){return values();},get snapshot(){return clone(state);},get canUndo(){return !!past.length;},get canRedo(){return !!future.length;},
  add:(...descriptors)=>{idle();try{requireValue(descriptors.length>0,'Provide at least one rule');const flat=flattenRules(descriptors);enforceChecks(flat,api.value);let next=sequence;const added=flat.map(d=>({...serialize(d),id:`r${++next}`})),answer=attempt(draft=>draft.rules.push(...added));if(!answer.ok)return answer;sequence=next;return {...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})};}catch(e){return failure(e);}},
  remove:handle=>{idle();const ids=typeof handle==='string'?[handle]:handle?.ids;return attempt(d=>{requireValue(Array.isArray(ids)&&ids.length&&ids.every(id=>d.rules.some(r=>r.id===id)),'Unknown rule handle','unknown-rule');d.rules=d.rules.filter(r=>!ids.includes(r.id));});},
  replace:(handle,...descriptors)=>{idle();try{const ids=typeof handle==='string'?[handle]:handle?.ids;requireValue(descriptors.length>0,'Provide replacement rules');const flat=flattenRules(descriptors);enforceChecks(flat,api.value);let next=sequence;const added=flat.map(d=>({...serialize(d),id:`r${++next}`}));const answer=attempt(d=>{requireValue(Array.isArray(ids)&&ids.length&&ids.every(id=>d.rules.some(r=>r.id===id)),'Unknown rule handle','unknown-rule');d.rules=[...d.rules.filter(r=>!ids.includes(r.id)),...added];});if(!answer.ok)return answer;sequence=next;return {...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})};}catch(e){return failure(e);}},
  edit:(target,patch,options)=>{idle();return modify(target,patch,true,options);},
  resize:bounds=>{idle();return attempt(d=>{requireValue(bounds&&Object.keys(bounds).length&&Object.keys(bounds).every(k=>['width','height'].includes(k)),'Provide canvas width and/or height');Object.assign(d,bounds);});},
  addObject:(id,box)=>{idle();return attempt(d=>{requireValue(validName(id)&&!bindings.has(id)&&box&&typeof box==='object'&&![...bindings.values()].includes(box),'Use a new name and object reference');bindings.set(id,box);tokens.set(id,{});d.nodes.push({...clone(box),id});});},
  deleteObject:target=>{idle();try{const id=resolve(target);return attempt(d=>{d.nodes=d.nodes.filter(n=>n.id!==id);d.rules=d.rules.filter(r=>!dependencies(r).has(id));bindings.delete(id);tokens.delete(id);});}catch(e){return failure(e);}},
  undo:()=>{idle();if(past.length){future.push(capture());restore(past.pop());}return result();},
  redo:()=>{idle();if(future.length){past.push(capture());restore(future.pop());}return result();},
  beginEdit:(target,options)=>{idle();intentOf(options);if(typeof target==='string'&&target.includes('.'))target=api.variable(target);const info=facadeInfo(target);let resolved=target;try{check(read(target));}catch{resolved=object(info?target:resolve(target));}const before=capture(),token={},base=before.state;gesture=token;const active=()=>requireValue(gesture===token,'Gesture is closed');return {update:(patch,override)=>{active();return modify(resolved,patch,false,override===undefined?options:override,base);},commit:()=>{active();gesture=undefined;remember(before);return result();},cancel:()=>{active();gesture=undefined;restore(before);return result();}};},
 };
 Object.defineProperty(api,PORTABLE,{value:groups=>flattenRules(groups).map(d=>({...serialize(d),...portableChecks(d,x=>check(read(x)))}))});
 Object.defineProperty(api,RAISE,{value:n=>{if(Number.isInteger(n)&&n>sequence)sequence=n;}});
 if(saved){
  const rules=importRules(api,saved.rules,serialize,descriptorFromRule);
  sequence=Math.max(floor,...rules.map(r=>Number(r.id.slice(1))));
  state=solve({...state,rules,...(exact?{nodes:clone(saved.nodes)}:{})},null,exact);
 }
 const relax=(draft,key)=>({...draft,...(key==='container'?{width:10000,height:10000}:key==='inset'?{inset:0}:{minSize:1e-6})});
 const replay=(draft,edits,e,skip)=>{
  const solved=solve(skip?relax(draft,skip):draft,edits);
  return e.constant+Object.entries(e.terms).reduce((v,[path,n])=>{
   const [id,key]=path.split('.');
   return v+n*(id==='$root'?{x:0,y:0,width:solved.width,height:solved.height}:solved.nodes.find(node=>node.id===id))[key];
  },0);
 };
 const label=e=>{
  const terms=Object.entries(e.terms).filter(([,n])=>n!==0),name=id=>id==='$root'?'container':id;
  if(e.constant!==0||!terms.length)return null;
  if(terms.length===1&&terms[0][1]===1){const [id,key]=terms[0][0].split('.');return `${name(id)}.${key}`;}
  const ids=new Set(terms.map(([key])=>key.split('.')[0]));
  if(ids.size!==1)return null;
  const [id]=ids;
  for(const [edge,spec] of Object.entries(edgeTerms))if(terms.length===Object.keys(spec).length&&terms.every(([key,n])=>spec[key.split('.')[1]]===n))return `${name(id)}.${edge}`;
  return null;
 };
 const builtins=draft=>[
  {key:'container',info:{kind:'container',width:draft.width,height:draft.height}},
  {key:'inset',info:{kind:'inset',value:draft.inset}},
  {key:'minSize',info:{kind:'minSize',value:draft.minSize}}
 ];
 const feasible=(draft,skip)=>{try{solve(skip?relax(draft,skip):draft);return true;}catch(error){return error.code!=='conflict';}};
 return lifecycle(api,{capture,restore,past,future,remember,idle,attempt,result,trace,replay,label,builtins,feasible,evaluate:e=>api.value(expression({...e,refs:[]})),from:snapshot=>createLayout.from(snapshot,{history:historyOption}),history,flat:()=>({...flatPaths(values()),'container.width':state.width,'container.height':state.height})});
};
/** Restore the wire format used by the workspace worker; public code uses createLayout.
 * @example const layout=fromSnapshot(snapshot);
 */
export const fromSnapshot=(snapshot,exact=false,{history,sequence}={})=>{
 requireValue(snapshot?.version===2&&Array.isArray(snapshot.nodes)&&Array.isArray(snapshot.rules),'Invalid model snapshot');
 const objects={};for(const {id,...box}of snapshot.nodes){requireValue(validName(id)&&!Object.hasOwn(objects,id),'Invalid object ID');objects[id]=box;}
 return makeLayout({bounds:{width:snapshot.width,height:snapshot.height},objects,inset:snapshot.inset,minSize:snapshot.minSize,history},snapshot,exact,sequence);
};
createLayout.from=(snapshot,options)=>fromSnapshot(snapshot,true,options);
export {descriptorFromRule};
/** Internal: solve a layout model state (nodes, serialized rules and edit rows) once, without building a live layout. The Window Algebra adapter uses it for its hot path; it is not exported from any entry point. */
export const solveModel=(state,edit)=>solve(state,edit);
