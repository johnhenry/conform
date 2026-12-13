import {createBackend,normalizeRow} from './backend.mjs';
import {read,expression,finite,property,boxReference,facadeInfo,flattenRules,readDescriptor,equal,atLeast,atMost,share,distribute} from './expressions.mjs';
const fields=['x','y','width','height'],clone=value=>structuredClone(value);
const validName=name=>typeof name==='string'&&/^[a-z][a-zA-Z0-9_]{0,31}$/.test(name)&&!['container','constructor','prototype'].includes(name);
const requireValue=(condition,message)=>{if(!condition)throw new TypeError(message);};
const sum=(...items)=>{const result={constant:0,terms:{}};for(const item of items){result.constant+=item.constant;for(const [key,n]of Object.entries(item.terms))result.terms[key]=(result.terms[key]??0)+n;}return result;};
const scale=(item,n)=>({constant:item.constant*n,terms:Object.fromEntries(Object.entries(item.terms).map(([key,v])=>[key,v*n]))});
const constant=n=>({constant:n,terms:{}});
const field=(id,key)=>({constant:0,terms:{[`${id}.${key}`]:1}});
const dependencies=rule=>new Set([...rule.expressions,...(rule.total?[rule.total]:[])].flatMap(e=>Object.keys(e.terms).map(key=>key.split('.')[0])).filter(id=>id!=='$root'));
const solve=(state,edit)=>{
 requireValue(state.nodes.length>=1&&state.nodes.length<=16,'Use 1–16 objects');requireValue(state.rules.length<=64,'Use at most 64 rule groups');
 requireValue(state.width>0&&state.height>0&&state.width<=10000&&state.height<=10000,'Canvas dimensions must be positive and ≤10000');
 finite(state.width);finite(state.height);finite(state.inset);finite(state.minSize);requireValue(state.inset>=0&&state.minSize>0,'Use nonnegative inset and positive minSize');
 const names=new Set();for(const node of state.nodes){requireValue(validName(node.id)&&!names.has(node.id),'Use unique object names, at most 32 characters; container is reserved');names.add(node.id);fields.forEach(key=>finite(node[key]));}
 const rows=[],add=(a,b,operator='==',strength='required',weight=1)=>{rows.push(normalizeRow(sum(a,scale(b,-1)),operator,strength,weight));};
 add(field('$root','width'),constant(state.width));add(field('$root','height'),constant(state.height));add(field('$root','x'),constant(0));add(field('$root','y'),constant(0));
 for(const n of state.nodes){add(field(n.id,'x'),constant(state.inset),'>=');add(field(n.id,'y'),constant(state.inset),'>=');add(field(n.id,'width'),constant(state.minSize),'>=');add(field(n.id,'height'),constant(state.minSize),'>=');add(sum(field(n.id,'x'),field(n.id,'width')),constant(state.width-state.inset),'<=');add(sum(field(n.id,'y'),field(n.id,'height')),constant(state.height-state.inset),'<=');}
 for(const r of state.rules){
  for(const e of [...r.expressions,...(r.total?[r.total]:[])]){finite(e.constant);for(const [key,n]of Object.entries(e.terms)){const [id,prop]=key.split('.');requireValue((id==='$root'||names.has(id))&&fields.includes(prop),'Rule references an absent object or unknown property');finite(n);}}
  if(r.type==='share')for(const e of r.expressions.slice(1))add(e,r.expressions[0],'==',r.strength,r.weight);
  else if(r.type==='distribute'){
   add(sum(...r.expressions),r.total);r.expressions.forEach((e,i)=>{add(e,constant(r.min[i]),'>=');if(r.max)add(e,constant(r.max[i]),'<=');if(i)add(scale(e,1/r.ratio[i]),scale(r.expressions[i-1],1/r.ratio[i-1]),'==',r.strength,r.weight);});
  }else add(r.expressions[0],r.expressions[1],{equal:'==',atLeast:'>=',atMost:'<='}[r.type],r.strength,r.weight);
 }
 // Active edit wins over size stays; position stays are the lowest public tier.
 if(edit)for(const [e,target]of edit)add(e,constant(target),'==','strong',1);
 for(const n of state.nodes)for(const key of fields)add(field(n.id,key),constant(n[key]),'==',['width','height'].includes(key)?'size-stay':'position-stay',1);
 requireValue(rows.length<=2048,'Expanded model exceeds 2048 constraints');
 const variableNames=[...new Set(rows.flatMap(r=>r.terms.map(([name])=>name)))];
 const backend=createBackend({tiers:['strong','medium','weak','size-stay','position-stay','stay']});let values;
 try{values=backend.solve({names:variableNames,normalized:rows});}finally{backend.dispose();}
 for(const r of rows.filter(r=>r.strength==='required')){const value=r.constant+r.terms.reduce((v,[name,n])=>v+n*values[name],0),error=r.operator==='=='?Math.abs(value):r.operator==='>='?Math.max(0,-value):Math.max(0,value);if(!Number.isFinite(error)||error>1e-6)throw Object.assign(new Error('Required constraints exceeded numerical tolerance'),{code:'conflict'});}
 const nodes=state.nodes.map(n=>({id:n.id,...Object.fromEntries(fields.map(key=>[key,values[`${n.id}.${key}`]]))}));
 nodes.forEach(n=>fields.forEach(key=>finite(n[key])));return {...state,nodes};
};
/** Create an affine geometry model with layout-owned property references.
 * @example const layout=createLayout({bounds:{width:600,height:400},objects:{photo:{x:16,y:16,width:100,height:80}}});
 */
export const createLayout=options=>makeLayout(options);
const makeLayout=({bounds,objects,inset=16,minSize=48},saved)=>{
 const owner={},rootToken={},refs=new WeakMap(),past=[],future=[];let sequence=0,gesture;
 requireValue(objects&&typeof objects==='object'&&!Array.isArray(objects),'Provide named objects');
 let bindings=new Map(Object.entries(objects)),tokens=new Map(Object.keys(objects).map(id=>[id,{}]));
 requireValue(new Set(bindings.values()).size===bindings.size,'Register each original object only once');
 let state=solve({version:2,width:bounds?.width,height:bounds?.height,inset,minSize,nodes:Object.entries(objects).map(([id,box])=>({...box,id})),rules:[]});
 const values=()=>Object.fromEntries(state.nodes.map(({id,...box})=>[id,box]));
 const result=extra=>({ok:true,values:values(),...extra});
 const capture=()=>({state:clone(state),bindings:new Map(bindings),tokens:new Map(tokens)});
 const restore=entry=>{state=entry.state;bindings=entry.bindings;tokens=entry.tokens;};
 const remember=before=>{if(JSON.stringify(before.state)!==JSON.stringify(state)){past.push(before);if(past.length>100)past.shift();future.length=0;}};
 const idle=()=>{if(gesture)throw new Error('Commit or cancel the active gesture first');};
 const resolve=target=>{
  const info=facadeInfo(target);if(info){requireValue(info.owner===owner&&tokens.get(info.id)===info.token,'Stale or foreign object reference');return info.id;}
  if(typeof target==='string'){requireValue(bindings.has(target),'Unknown object name');return target;}
  for(const [id,ref]of bindings)if(ref===target)return id;throw new TypeError('Unknown object reference');
 };
 const object=target=>{const id=resolve(target),token=tokens.get(id);if(!refs.has(token))refs.set(token,boxReference(owner,token,id));return refs.get(token);};
 const check=data=>{requireValue(!data.owner||data.owner===owner,'References belong to another layout');for(const ref of data.refs)requireValue(ref.id==='$root'?ref.token===rootToken:tokens.get(ref.id)===ref.token,'Stale or foreign property reference');return {constant:data.constant,terms:{...data.terms}};};
 const serialize=descriptor=>{const {expressions,total,...rest}=readDescriptor(descriptor);return {...clone(rest),expressions:expressions.map(check),...(total?{total:check(total)}:{})};};
 const failure=error=>({ok:false,reason:error.code==='conflict'?'conflict':'invalid',message:error.message,values:values()});
 const attempt=(change,edits,record=true)=>{const before=capture(),draft=clone(state);try{change(draft);state=solve(draft,edits);if(record)remember(before);return result();}catch(error){restore(before);return {...failure(error),...(error.code==='conflict'?{draft:clone(draft)}:{})};}};
 const modify=(target,patch,record=true)=>{
  try{let edits;
   if(typeof patch==='number')edits=[[check(read(typeof target==='string'?api.variable(target):target)),finite(patch)]];
   else{const id=resolve(target);requireValue(patch&&Object.keys(patch).length>0&&Object.keys(patch).every(key=>fields.includes(key)),'Use x, y, width, or height in an edit');edits=Object.entries(patch).map(([key,n])=>[field(id,key),finite(n)]);}
   return attempt(()=>{},edits,record);
  }catch(error){return failure(error);}
 };
 const api={
  variable:path=>{requireValue(typeof path==='string'&&path.split('.').length===2,'Use object.property');const [id,key]=path.split('.');const ref=id==='container'?api.container:object(id);requireValue(Object.hasOwn(ref,key),'Unknown property');return ref[key];},
  value:target=>{const data=check(read(typeof target==='string'?api.variable(target):target));return data.constant+Object.entries(data.terms).reduce((n,[path,c])=>{const [id,key]=path.split('.');return n+c*(id==='$root'?({x:0,y:0,width:state.width,height:state.height})[key]:values()[id][key]);},0);},
  get refs(){return Object.freeze(Object.fromEntries([...bindings.keys()].map(id=>[id,object(id)])));},
  object,container:boxReference(owner,rootToken,'$root'),
  get values(){return values();},get snapshot(){return clone(state);},get canUndo(){return !!past.length;},get canRedo(){return !!future.length;},
  add:(...descriptors)=>{idle();try{requireValue(descriptors.length>0,'Provide at least one rule');const added=flattenRules(descriptors).map(d=>({...serialize(d),id:`r${++sequence}`})),answer=attempt(draft=>draft.rules.push(...added));return answer.ok?{...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})}:answer;}catch(e){return failure(e);}},
  remove:handle=>{idle();const ids=typeof handle==='string'?[handle]:handle?.ids;return attempt(d=>{requireValue(Array.isArray(ids)&&ids.length&&ids.every(id=>d.rules.some(r=>r.id===id)),'Unknown rule handle');d.rules=d.rules.filter(r=>!ids.includes(r.id));});},
  replace:(handle,...descriptors)=>{idle();try{const ids=typeof handle==='string'?[handle]:handle?.ids;requireValue(descriptors.length>0,'Provide replacement rules');const added=flattenRules(descriptors).map(d=>({...serialize(d),id:`r${++sequence}`}));const answer=attempt(d=>{requireValue(Array.isArray(ids)&&ids.length&&ids.every(id=>d.rules.some(r=>r.id===id)),'Unknown rule handle');d.rules=[...d.rules.filter(r=>!ids.includes(r.id)),...added];});return answer.ok?{...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})}:answer;}catch(e){return failure(e);}},
  edit:(target,patch)=>{idle();return modify(target,patch);},
  resize:bounds=>{idle();return attempt(d=>{requireValue(bounds&&Object.keys(bounds).length&&Object.keys(bounds).every(k=>['width','height'].includes(k)),'Provide canvas width and/or height');Object.assign(d,bounds);});},
  addObject:(id,box)=>{idle();return attempt(d=>{requireValue(validName(id)&&!bindings.has(id)&&box&&typeof box==='object'&&![...bindings.values()].includes(box),'Use a new name and object reference');bindings.set(id,box);tokens.set(id,{});d.nodes.push({...clone(box),id});});},
  deleteObject:target=>{idle();try{const id=resolve(target);return attempt(d=>{d.nodes=d.nodes.filter(n=>n.id!==id);d.rules=d.rules.filter(r=>!dependencies(r).has(id));bindings.delete(id);tokens.delete(id);});}catch(e){return failure(e);}},
  undo:()=>{idle();if(past.length){future.push(capture());restore(past.pop());}return result();},
  redo:()=>{idle();if(future.length){past.push(capture());restore(future.pop());}return result();},
  beginEdit:target=>{idle();if(typeof target==='string'&&target.includes('.'))target=api.variable(target);const info=facadeInfo(target);let resolved=target;try{check(read(target));}catch{resolved=object(info?target:resolve(target));}const before=capture(),token={};gesture=token;const active=()=>requireValue(gesture===token,'Gesture is closed');return {update:patch=>{active();return modify(resolved,patch,false);},commit:()=>{active();gesture=undefined;remember(before);return result();},cancel:()=>{active();gesture=undefined;restore(before);return result();}};},
 };
 if(saved){
  const ids=new Set();const imported=saved.rules.map(rule=>{requireValue(/^r[1-9][0-9]*$/.test(rule.id)&&!ids.has(rule.id),'Invalid rule ID');ids.add(rule.id);sequence=Math.max(sequence,Number(rule.id.slice(1)));return {...serialize(descriptorFromRule(api,rule)),id:rule.id};});
  state=solve({...state,rules:imported});
 }
 return api;
};
/** Restore the wire format used by the workspace worker; public code uses createLayout.
 * @example const layout=fromSnapshot(snapshot);
 */
export const fromSnapshot=snapshot=>{
 requireValue(snapshot?.version===2&&Array.isArray(snapshot.nodes)&&Array.isArray(snapshot.rules),'Invalid model snapshot');
 const objects={};for(const {id,...box}of snapshot.nodes){requireValue(validName(id)&&!Object.hasOwn(objects,id),'Invalid object ID');objects[id]=box;}
 return makeLayout({bounds:{width:snapshot.width,height:snapshot.height},objects,inset:snapshot.inset,minSize:snapshot.minSize},snapshot);
};
export const descriptorFromRule=(layout,rule)=>{
 const convert=e=>{requireValue(e&&e.terms&&typeof e.terms==='object'&&!Array.isArray(e.terms),'Invalid expression');let result=expression({constant:finite(e.constant),terms:{},refs:[],owner:null});for(const [key,n]of Object.entries(e.terms)){const parts=key.split('.');requireValue(parts.length===2&&fields.includes(parts[1]),'Invalid property');const ref=parts[0]==='$root'?layout.container:layout.object(parts[0]);result=result.plus(ref[parts[1]].times(finite(n)));}return result;};
 requireValue(Array.isArray(rule.expressions),'Invalid expressions');const expr=rule.expressions.map(convert),options={strength:rule.strength,weight:rule.weight};
 if(rule.type==='share')return share(expr,options);
 if(rule.type==='distribute')return distribute(expr,{...options,total:convert(rule.total),min:rule.min,max:rule.max??undefined,ratio:rule.ratio});
 requireValue(['equal','atLeast','atMost'].includes(rule.type)&&expr.length===2,'Invalid constraint');return {equal,atLeast,atMost}[rule.type](...expr,options);
};
