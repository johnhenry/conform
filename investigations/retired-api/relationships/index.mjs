import {solve} from './solver.mjs';
import {clone,validate,verify} from './model.mjs';
export {shareWidth} from './widths.mjs';
const relation=(type,from,to,amount=0)=>Object.freeze({type,from,to,amount});
/** Persistent model relationships; targets are model keys or registered object references, never DOM elements.
 * @example layout.add(rightOf(caption, photo, {gap:24}), alignTop(photo, 'caption'));
 */
export const rightOf=(object,anchor,{gap=0}={})=>relation('right-of',anchor,object,gap);
export const alignTop=(a,b)=>relation('align-y',a,b);
export const alignLeft=(a,b)=>relation('align-x',a,b);
export const equalWidth=(a,b)=>relation('equal-width',a,b);
export const equalHeight=(a,b)=>relation('equal-height',a,b);
export const pinX=(object,x)=>relation('pin-x',object,undefined,x);
const values=model=>Object.fromEntries(model.nodes.map(({id,...box})=>[id,box]));
const solveModel=(model,edit)=>{validate(model,edit);const answer=solve(model,edit);verify(model,answer.nodes);return {...model,nodes:answer.nodes};};
/** Synchronous, dependency-free relationship model. CSS or another renderer paints values.
 * @example const layout=createLayout({bounds:{width:760,height:420},objects:{photo:{x:32,y:60,width:140,height:90}}});
 */
export const createLayout=({bounds,objects,priority=Object.keys(objects??{})})=>{
  const ids=Object.keys(objects??{});
  let bindings=new Map(ids.map(id=>[id,objects[id]]));
  if([...bindings.values()].some(ref=>!ref||typeof ref!=='object'))throw new TypeError('Register model objects with geometry');
  if(new Set(bindings.values()).size!==ids.length)throw new TypeError('The same object cannot be registered under multiple names');
  const resolve=target=>{
    if(typeof target==='string'){if(bindings.has(target))return target;throw new TypeError(`Unknown object name: ${target}`);}
    for(const [id,ref]of bindings)if(ref===target)return id;
    throw new TypeError('Unknown object reference; register it with this layout first');
  };
  const order=priority.map(resolve);
  if(order.length!==ids.length||new Set(order).size!==ids.length)throw new TypeError('priority must contain every object exactly once');
  let current=solveModel({version:1,...clone(bounds),nodes:order.map(id=>({...clone(objects[id]),id})),rules:[]});
  const capture=()=>({model:clone(current),bindings:new Map(bindings)});
  const restore=state=>{current=state.model;bindings=state.bindings;};
  let past=[],future=[],gesture,counter=0;
  const result=(extra={})=>({ok:true,values:values(current),...extra});
  const history=before=>{if(JSON.stringify(before.model)!==JSON.stringify(current)){past.push(before);if(past.length>100)past.shift();future=[];}};
  const attempt=(draft,edit,record=true,nextBindings=bindings)=>{
    const before=capture();
    try{current=solveModel(draft,edit);bindings=nextBindings;if(record)history(before);return result();}
    catch(error){
      if(error.code!=='infeasible')return {ok:false,reason:'invalid',message:error.message,values:values(current),conflicts:[]};
      let candidates=[...draft.rules];
      // Size relationships alter the next phase, so restart reduction after each removal.
      reduction: while(true){for(const rule of candidates){const reduced=candidates.filter(r=>r.id!==rule.id);try{solveModel({...draft,rules:reduced},edit);}catch(e){if(e.code!=='infeasible')throw e;candidates=reduced;continue reduction;}}break;}
      return {ok:false,reason:'conflict',message:'Relationships cannot fit the required bounds and size policy.',values:values(current),conflicts:clone(candidates),draft:clone(draft)};
    }
  };
  const idle=()=>{if(gesture)throw new Error('Commit or cancel the active edit first');};
  const invalid=message=>({ok:false,reason:'invalid',message,values:values(current),conflicts:[]});
  const edit=(target,patch,record=true)=>{
    let id;try{id=resolve(target);}catch(error){return invalid(error.message);}
    const keys=Object.keys(patch??{});
    if(!keys.length||keys.some(k=>!['x','y','width','height'].includes(k))||(keys.some(k=>['x','y'].includes(k))&&keys.some(k=>['width','height'].includes(k))))return invalid('Edit position or size in one operation, not both');
    const draft=clone(current);Object.assign(draft.nodes.find(n=>n.id===id),patch);
    return attempt(draft,{id,kind:keys.some(k=>['x','y'].includes(k))?'move':'resize'},record);
  };
  return {
    get values(){return values(current);},
    get snapshot(){return clone(current);},
    get canUndo(){return past.length>0;},get canRedo(){return future.length>0;},
    add:(...rules)=>{idle();if(!rules.length)return invalid('Provide at least one relationship');let added;try{added=rules.map(r=>({type:r.type,from:resolve(r.from),...(r.type==='pin-x'?{}:{to:resolve(r.to)}),amount:r.amount,id:`r${++counter}`}));}catch(error){return invalid(error.message);}const answer=attempt({...clone(current),rules:[...clone(current.rules),...added]});return answer.ok?{...answer,handle:Object.freeze({ids:Object.freeze(added.map(r=>r.id))})}:answer;},
    remove:handle=>{idle();const ids=typeof handle==='string'?[handle]:handle?.ids;if(!Array.isArray(ids)||!ids.length||ids.some(id=>!current.rules.some(r=>r.id===id)))return invalid('Unknown relationship handle');return attempt({...clone(current),rules:current.rules.filter(r=>!ids.includes(r.id))});},
    edit:(id,patch)=>{idle();return edit(id,patch);},
    resize:bounds=>{idle();if(!bounds||Object.keys(bounds).some(k=>!['width','height'].includes(k)))return invalid('Only width and height are canvas bounds');return attempt({...clone(current),...bounds});},
    deleteObject:target=>{idle();let id;try{id=resolve(target);}catch(error){return invalid(error.message);}const next=new Map(bindings);next.delete(id);return attempt({...clone(current),nodes:current.nodes.filter(n=>n.id!==id),rules:current.rules.filter(r=>r.from!==id&&r.to!==id)},undefined,true,next);},
    addObject:(id,box)=>{idle();if(!box||typeof box!=='object')return invalid('Register a model object with geometry');if([...bindings.values()].includes(box))return invalid('The same object cannot be registered under multiple names');const next=new Map(bindings);next.set(id,box);return attempt({...clone(current),nodes:[...clone(current.nodes),{...clone(box),id}]},undefined,true,next);},
    undo:()=>{idle();if(past.length){future.push(capture());restore(past.pop());}return result();},
    redo:()=>{idle();if(future.length){past.push(capture());restore(future.pop());}return result();},
    beginEdit:target=>{
      idle();const id=resolve(target);
      const before=capture(),token={};gesture=token;
      const active=()=>{if(gesture!==token)throw new Error('Edit session is closed');};
      return {update:patch=>{active();return edit(id,patch,false);},commit:()=>{active();gesture=undefined;history(before);return result();},cancel:()=>{active();restore(before);gesture=undefined;return result();}};
    },
  };
};
