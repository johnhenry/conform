import {inspection} from './inspection.mjs';
import {fixed,read} from './expressions.mjs';
import {sameState,TOLERANCE,problem} from './outcome.mjs';
import {diffValid} from './diff.mjs';
import {movedPaths,categoryFor,makeStep,stepFilter} from './history.mjs';
import {OBSERVE,OPEN,HISTORY} from './internal.mjs';
import {prepare,commandOf,attemptOf,targetName} from './observe.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Accepted states within solver noise are the same state, for history and for notifications alike.
const close=sameState;
const order=(a,b)=>a<b?-1:a>b?1:0;
const byId=(a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1));
const fieldKey=key=>key.startsWith('$root.')?'container.'+key.slice(6):key;
const plainLabel=e=>{
 const terms=Object.entries(e.terms).filter(([,n])=>n!==0);
 return e.constant===0&&terms.length===1&&terms[0][1]===1?fieldKey(terms[0][0]):null;
};
const adjustedEffect=effect=>Math.abs(effect.requested-effect.accepted)>TOLERANCE;
// A later edit of the same path replaces an earlier one: only its final word decides whether the request was adjusted.
const finalEdits=edits=>{const last=new Map();edits.forEach((edit,i)=>last.set(edit.path??`#${i}`,edit));return [...last.values()];};
const anyAdjusted=edits=>finalEdits(edits).some(adjustedEffect);
const touches=(rule,watch)=>[...rule.expressions,...(rule.total?[rule.total]:[])].some(e=>Object.keys(e.terms).some(key=>watch.has(fieldKey(key))));
const OPTIONS=['name','context','diagnose'];
const UNKNOWN=makeStep({kind:'unknown'});
export const importRules=(api,rules,serialize,descriptor)=>{
 const seen=new Set();
 if(!Array.isArray(rules)||rules.length>64)throw new TypeError('Invalid rules');
 return rules.map(rule=>{
  const {id,disabled}=rule;
  if(typeof id!=='string'||!/^r[1-9]\d{0,14}$/.test(id)||seen.has(id)||(disabled!==undefined&&typeof disabled!=='boolean'))throw new TypeError('Invalid rule ID or status');
  seen.add(id);
  return {...serialize(descriptor(api,rule)),id,...(disabled?{disabled}: {})};
 });
};

/** Share history, notification and diagnostic semantics across model domains.
 * @example model.transaction(m=>{m.edit('a',10);m.edit('b',20);});
 */
export const lifecycle=(api,{capture,restore,past,future,remember,idle,attempt,result,from,trace,replay,evaluate,label=plainLabel,builtins=()=>[],feasible,history={on:true},flat=()=>({})})=>{
 const initial=capture(),listeners=new Set(),steps=new WeakMap();
 let saved=initial;
 const stepOf=entry=>steps.get(entry);
 const labelOf=entry=>stepOf(entry)?.label??null;
 const entryState=entry=>entry.state??entry;
 const idsOf=handle=>typeof handle==='string'?[handle]:handle?.ids;
 const has=handle=>{
  const ids=idsOf(handle),rules=api.snapshot.rules;
  return Array.isArray(ids)&&ids.length>0&&ids.every(id=>rules.some(r=>r.id===id));
 };
 const inspect=target=>inspection(api,target,evaluate);
 Object.defineProperties(api,{
  rules:{get:()=>api.snapshot.rules},
  canReset:{get:()=>!close(entryState(initial),entryState(capture()))},
  undoLabel:{get:()=>labelOf(past.at(-1))},
  redoLabel:{get:()=>labelOf(future.at(-1))},
  dirty:{get:()=>!close(entryState(saved),entryState(capture()))},
  history:{get:()=>({
   undo:past.map(entry=>stepOf(entry)??UNKNOWN).reverse(),
   redo:future.map(entry=>stepOf(entry)??UNKNOWN).reverse()
  })}
 });
 let batch,notifying=false,filtering=false,gestures=0;
 // Observers of committed mutations (recording and sync). Nothing is computed for them while the set is empty.
 const observers=new Set();
 Object.defineProperty(api,OBSERVE,{value:fn=>{observers.add(fn);return ()=>{observers.delete(fn);};}});
 Object.defineProperty(api,OPEN,{get:()=>gestures});
 Object.defineProperty(api,HISTORY,{value:Object.freeze({on:history.on,limit:history.limit})});
 // Observers run inside the notifying guard: one that tries to edit the model is refused instead of re-entering a commit.
 const emit=event=>{
  const was=notifying;notifying=true;
  try{for(const fn of [...observers]){try{fn(event);}catch(error){report(error);}}}
  finally{notifying=was;}
 };
 // A gesture changes the live values before it commits, so a recorder or host that starts mid-gesture waits for this.
 const gestureEnded=()=>{gestures--;if(observers.size)emit({type:'idle'});};
 const settle=(item,answer)=>({...item,command:commandOf(api,item,answer)});
 const guard=()=>{if(notifying||filtering)throw new Error('Cannot mutate during '+(filtering?'a where predicate':'notification'));idle();};
 const report=error=>{if(globalThis.reportError)globalThis.reportError(error);else console.error(error);};
 const watchOptions=options=>{
  if(options===undefined)return {};
  if(options===null||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(key=>key!=='schedule'))throw new TypeError('Expected options with only schedule');
  if(options.schedule!==undefined&&typeof options.schedule!=='function')throw new TypeError('schedule must be a function that accepts a task');
  return options;
 };
 // subscribe(listener, options?) watches every value; subscribe(target, listener, options?) watches one.
 // Without a schedule a listener runs inside the commit that changed it. With one, the commit only asks the
 // scheduler for a task; the task reads the latest accepted value when it runs, so a burst is one delivery.
 const subscribe=(...args)=>{
  const whole=typeof args[0]==='function',target=whole?undefined:args[0],listener=whole?args[0]:args[1];
  if(typeof listener!=='function')throw new TypeError('Provide a listener');
  const {schedule}=watchOptions(whole?args[1]:args[2]);
  const get=()=>whole?api.values:api.value(target);
  const read=()=>{try{return get();}catch{return undefined;}};
  let delivered=get(),closed=false,pending=false,generation=0;
  const deliver=()=>{
   const next=read();
   if(close(delivered,next))return;
   const previous=delivered;delivered=next;
   listener(whole?api.values:next,previous);
  };
  const task=token=>()=>{
   if(token!==generation||closed)return;
   pending=false;
   try{deliver();}catch(error){report(error);}
  };
  const send=!schedule?deliver:()=>{
   if(pending||closed)return;
   if(close(delivered,read()))return;
   pending=true;
   const mine=++generation;
   // A scheduler that throws must not leave the watcher waiting for a task that will never run: the error is
   // reported by the commit that triggered it, and the next change asks the scheduler again.
   try{schedule(task(mine));}catch(error){if(generation===mine){pending=false;generation++;}throw error;}
  };
  listeners.add(send);
  const stop=()=>{closed=true;pending=false;generation++;listeners.delete(send);};
  const flush=()=>{
   if(!pending||closed)return;
   if(batch||notifying)throw new Error('Cannot flush during a transaction, simulation or notification');
   pending=false;generation++;
   try{deliver();}catch(error){report(error);}
  };
  const cancel=()=>{
   if(!pending)return;
   pending=false;generation++;
  };
  Object.defineProperties(stop,{flush:{value:flush},cancel:{value:cancel},pending:{get:()=>pending},closed:{get:()=>closed}});
  return stop;
 };
 const observe=(...args)=>{
  const stop=subscribe(...args);
  return {dispose:stop,[Symbol.dispose]:stop,flush:stop.flush,cancel:stop.cancel,get pending(){return stop.pending;},get closed(){return stop.closed;}};
 };
 const notify=()=>{
  notifying=true;
  try{for(const send of [...listeners])if(listeners.has(send)){
   try{send();}catch(error){report(error);}
  }}finally{notifying=false;}
 };
 const effects=()=>(trace.last?.edits??[]).filter(([,,tier])=>tier!=='intent').map(([e,target])=>({path:label(e),requested:target,accepted:evaluate(e)}));
 const conclude=(answer,before,{edit=false,key}={})=>{
  if(!answer.ok)return answer;
  const edits=edit?effects():[];
  const adjusted=anyAdjusted(edits);
  const changed=!sameState(entryState(before),entryState(capture()));
  if(batch){
   batch.edits.push(...edits);
   if(edit)for(const [e] of trace.last.edits.filter(([,,tier])=>tier!=='intent'))for(const k of Object.keys(e.terms))batch.fields.add(fieldKey(k));
  }
  return {...answer,outcome:adjusted?'adjusted':changed?'applied':'unchanged',edits};
 };
 const impliedConflict=(conflict,earlier=[])=>{
  if(!conflict)return null;
  const {draft,edits}=conflict;
  const rules=draft.rules.filter(r=>!r.disabled&&(r.strength==='required'||r.type==='distribute'));
  if(rules.some(r=>[...r.expressions,...(r.total?[r.total]:[])].some(e=>e.tree))||!feasible)return null;
  const make=list=>({...draft,rules:list});
  if(feasible(make(rules)))return null;
  let kept=rules;
  // Deletion filter: drop every rule the conflict survives without. Rule order is ID order, so the answer is deterministic.
  for(const rule of rules){
   const trial=kept.filter(r=>r!==rule);
   if(!feasible(make(trial)))kept=trial;
  }
  const limits=builtins(draft);
  let implicated=limits.filter(({key})=>feasible(make(kept),key));
  if(!implicated.length)implicated=kept.length?[]:limits;
  return {
   kind:'infeasible',minimal:true,
   rules:kept.map(r=>({id:r.id,...(r.name?{name:r.name}:{}),type:r.type,strength:r.strength})),
   bounds:implicated.map(({info})=>info),
   edits:[...earlier.map(({path,requested})=>({path,requested})),...(edits??[]).filter(([,,tier])=>tier!=='intent').map(([e,target])=>({path:label(e),requested:target}))]
  };
 };
 const buildChange=(beforeSnapshot,afterSnapshot,details)=>{
  const diff=diffValid(beforeSnapshot,afterSnapshot);
  const requested=[...new Set(details.edits.map(e=>e.path).filter(Boolean))].sort(order);
  const adjusted=[...new Set(finalEdits(details.edits).filter(adjustedEffect).map(e=>e.path).filter(Boolean))].sort(order);
  const watch=new Set([...diff.paths,...details.fields]);
  return {diff,context:{
   requested,adjusted,
   affected:diff.paths.filter(path=>!details.fields.has(path)),
   rules:afterSnapshot.rules.filter(r=>!r.disabled&&touches(r,watch)).map(r=>({id:r.id,...(r.name?{name:r.name}:{})})).sort(byId),
   replacements:details.replacements.map(({removed,added})=>({removed:[...removed],added:[...added]}))
  }};
 };
 const run=(fn,simulating,options)=>{
  guard();
  if(options!==undefined&&(options===null||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(key=>!OPTIONS.includes(key))))throw new TypeError('Expected options with only '+OPTIONS.join(', '));
  const {name,context=false,diagnose=false}=options??{};
  if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>128))throw new TypeError('Invalid transaction name');
  if(typeof context!=='boolean'||typeof diagnose!=='boolean')throw new TypeError('context and diagnose must be booleans');
  if(batch||typeof fn!=='function'||fn.constructor?.name==='AsyncFunction')throw new TypeError('Use a synchronous, non-nested callback');
  const before=capture(),undo=past.slice(),redo=future.slice(),last=trace.last,lastConflict=trace.conflict,beforeSnapshot=context?api.snapshot:undefined;
  const startFlat=history.on?flat():undefined;
  const staged=batch={original:api.values,edits:[],fields:new Set(),replacements:[],rules:new Set(),categories:new Set(),ops:[],watched:observers.size>0};let commit=false,rejection;
  // The callback gets a view that stops working when this call ends, so a
  // deferred edit from an async callback cannot reach the live model.
  let open=true;
  const guarded=new Proxy(api,Object.fromEntries(['get','set','has','deleteProperty','defineProperty','ownKeys','getOwnPropertyDescriptor'].map(trap=>[trap,(target,...args)=>{
   if(!open)throw new TypeError('The model passed to a simulate or transaction callback is no longer valid after the call returned; use it synchronously');
   return Reflect[trap](target,...args);
  }])));
  try{
   const returned=fn(guarded);
   if(returned?.then)throw new TypeError('Use a synchronous callback');
   if(batch.failure){
    const failed={...batch.failure,values:batch.original};
    rejection=true;staged.rejected=batch.failure;
    if(diagnose&&failed.reason==='infeasible')failed.conflict=impliedConflict(batch.conflict,batch.edits);
    return failed;
   }
   const answer=result(),changed=!sameState(entryState(before),entryState(capture()));
   const done={...answer,outcome:anyAdjusted(batch.edits)?'adjusted':changed?'applied':'unchanged',edits:batch.edits};
   if(context)done.change=buildChange(beforeSnapshot,api.snapshot,batch);
   commit=!simulating;return done;
  }finally{
   open=false;batch=undefined;past.splice(0,past.length,...undo);future.splice(0,future.length,...redo);
   if(commit){
    remember(before);
    if(history.on&&past.at(-1)===before)steps.set(before,makeStep({kind:'transaction',label:name??null,paths:[...movedPaths(startFlat,flat()),...staged.edits.map(e=>e.path).filter(Boolean)],rules:[...staged.rules],categories:[...staged.categories]}));
    if(staged.watched&&observers.size)emit({type:'transaction',name:name??null,ops:staged.ops.map(op=>settle(op,op.answer)),stepped:history.on&&past.at(-1)===before,historyOn:history.on});
    notify();
   }
   else{
    restore(before);trace.last=last;
    if(rejection&&!simulating&&staged.watched&&observers.size)emit({type:'transaction',rejected:true,name:name??null,ops:staged.ops.map(op=>op.failed?{...op,command:attemptOf(api,op)}:settle(op,op.answer)),reason:staged.rejected.reason,category:staged.rejected.category,message:staged.rejected.message,index:staged.ops.findIndex(op=>op.failed)});
    // A rejected transaction supersedes the earlier rejection, so the stale one must not be reported: it explains nothing now (pass diagnose to the transaction to explain it). A simulation changes no diagnostics and a throw is not a rejection.
    trace.conflict=rejection&&!simulating?undefined:lastConflict;
   }
  }
 };
 const toggle=(handle,disabled)=>attempt(d=>{
  const ids=idsOf(handle);
  if(!Array.isArray(ids)||!ids.length)throw problem('unknown-rule','Unknown rule handle');
  if(disabled===undefined)disabled=ids.every(id=>!d.rules.find(r=>r.id===id)?.disabled);
  for(const id of ids){
   const rule=d.rules.find(r=>r.id===id);
   if(!rule)throw problem('unknown-rule','Unknown rule handle');
   if(disabled)rule.disabled=true;else delete rule.disabled;
  }
 });
 Object.assign(api,{
  subscribe,observe,markSaved:()=>{saved=capture();},
  clone:()=>from(api.snapshot),
  inspect,has,rulesFor:target=>inspect(target).constraints,
  variables:fixed(paths=>{
   if(!Array.isArray(paths))throw new TypeError('Provide an array of paths');
   return Array.from(paths,api.variable);
  }),
  toggle:handle=>toggle(handle),
  clear:()=>attempt(d=>{d.rules=[];}),
  clearHistory:()=>{
   guard();if(batch)throw new Error('History is unavailable in a transaction');
   past.length=future.length=0;
  },
  transaction:(fn,options)=>run(fn,false,options),simulate:(fn,options)=>run(fn,true,options),
  reset:()=>{const before=capture();restore(initial);remember(before);return result();},
  disable:h=>toggle(h,true),enable:h=>toggle(h,false),
  explainConflict:()=>impliedConflict(trace.conflict),
  explain:target=>{
   const accepted=api.value(target),e=read(typeof target==='string'?api.variable(target):target);
   const last=trace.last;
   const index=last?.edits.findIndex(([x,,tier])=>tier!=='intent'&&same(x.tree,e.tree)&&x.constant===e.constant&&same(x.terms,e.terms))??-1;
   const requested=index<0?null:last.edits[index][1],limitedBy=[],limits=[];
   if(requested!==null&&Math.abs(accepted-requested)>1e-6){
    const gap=Math.abs(accepted-requested);
    for(const rule of last.draft.rules){
     if(rule.disabled)continue;
     try{
      const value=replay({...last.draft,rules:last.draft.rules.filter(r=>r!==rule)},last.edits,e);
      if(Math.abs(value-requested)+1e-6<gap){limitedBy.push(rule.name??rule.id);limits.push({kind:'rule',id:rule.id,...(rule.name?{name:rule.name}:{})});}
     }catch{/* A rejected counterfactual supplies no evidence. */}
    }
    for(const {key,info} of builtins(last.draft)){
     try{if(Math.abs(replay(last.draft,last.edits,e,key)-requested)+1e-6<gap)limits.push(info);}catch{/* No evidence. */}
    }
   }
   return {requested,accepted,limitedBy,limits};
  }
 });
const ruleIdsOf=(key,args,answer,cleared)=>{
  if(key==='add')return answer.handle?.ids??[];
  if(key==='replace')return [...(idsOf(args[0])??[]),...(answer.handle?.ids??[])];
  if(['remove','enable','disable','toggle'].includes(key))return idsOf(args[0])??[];
  return key==='clear'?cleared:[];
 };
 // The predicate may read the model but not change it: it runs under the same guard as a notification.
 const stepMatching=(stack,where)=>{
  filtering=true;
  try{for(let i=stack.length-1;i>=0;i--)if(where(stepOf(stack[i])??UNKNOWN))return stack.length-i;}finally{filtering=false;}
  return 0;
 };
 // Undo and redo take whole steps. With a filter they go back through the nearest matching step and take every step on the way.
 const travel=(key,mutate,args)=>{
  if(args.length>1)throw new TypeError('Expected at most one options argument');
  let where;
  if(args.length&&args[0]!==undefined){
   const options=args[0];
   if(options===null||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(name=>name!=='where'))throw new TypeError('Expected options with only where');
   if(options.where!==undefined)where=stepFilter(options.where);
  }
  const stack=key==='undo'?past:future,other=key==='undo'?future:past;
  const count=where?stepMatching(stack,where):1;
  if(where&&!count)return {...result(),outcome:'unchanged',edits:[]};
  const before=capture(),available=stack.length>=count&&count>0;
  let answer;
  for(let n=0;n<count;n++){
   const moving=stepOf(stack.at(-1));
   answer=mutate();
   if(moving&&other.length)steps.set(other.at(-1),moving);
  }
  trace.conflict=undefined;trace.last=undefined;
  const done=conclude(answer,before);
  if(observers.size&&available)emit({type:'travel',key,steps:count,where:!!where});
  notify();
  return done;
 };
 for(const key of ['edit','add','remove','replace','resize','addObject','deleteObject','enable','disable','toggle','clear','undo','redo','reset']){
  const mutate=api[key];if(!mutate)continue;
  api[key]=(...args)=>{
   guard();
   if(batch&&['undo','redo'].includes(key))throw new Error('History is unavailable in a transaction');
   if(key==='undo'||key==='redo')return travel(key,mutate,args);
   const before=capture(),top=past.at(-1),startFlat=history.on&&!batch?flat():undefined,cleared=key==='clear'?api.rules.map(r=>r.id):[];
   const watching=observers.size>0&&(!batch||(batch.watched&&!batch.failure)),rules=watching?prepare(api,key,args)?.rules:undefined,item={key,args,rules,cleared};
   if(watching&&key==='toggle'){
    // Decided now: by the time the transaction commits a later call may have flipped the rule again.
    const ids=idsOf(args[0]);
    if(Array.isArray(ids)&&ids.length)item.disable=ids.every(id=>!api.rules.find(r=>r.id===id)?.disabled);
   }
   const answer=mutate(...args);
   if(!answer.ok){
    if(batch&&!batch.failure){batch.failure=answer;batch.conflict=trace.conflict;if(watching)batch.ops.push({...item,answer,failed:true});}
    else if(!batch&&watching){const command=attemptOf(api,item);if(command)emit({type:'attempt',command,reason:answer.reason,category:answer.category,message:answer.message});}
    return answer;
   }
   trace.conflict=undefined;
   if(key!=='edit')trace.last=undefined;
   if(key==='replace'&&batch)batch.replacements.push({removed:idsOf(args[0]),added:answer.handle.ids});
   const done=conclude(answer,before,{edit:key==='edit',key});
   if(batch){
    batch.categories.add(categoryFor(key));
    for(const id of ruleIdsOf(key,args,answer,cleared))batch.rules.add(id);
    if(watching)batch.ops.push({...item,answer});
   }else{
    if(history.on&&past.at(-1)!==top)steps.set(past.at(-1),makeStep({kind:key,paths:[...movedPaths(startFlat,flat()),...done.edits.map(e=>e.path).filter(Boolean)],rules:ruleIdsOf(key,args,answer,cleared),categories:[categoryFor(key)]}));
    if(watching&&observers.size)emit({type:'op',key,...settle(item,answer),outcome:done.outcome,stepped:history.on&&past.at(-1)!==top,historyOn:history.on});
    notify();
   }
   return done;
  };
 }
 api.canUndoWhere=where=>{const test=stepFilter(where);return stepMatching(past,test)>0;};
 api.canRedoWhere=where=>{const test=stepFilter(where);return stepMatching(future,test)>0;};
 const begin=api.beginEdit;
 api.beginEdit=(target,options)=>{
  guard();if(batch)throw new Error('Gestures require a separate commit');
  const last=trace.last,lastConflict=trace.conflict,g=begin(target,options);
  let open=true;gestures++;
  const start=capture(),startFlat=history.on?flat():undefined,requested=new Set(),watched=observers.size>0,startSnapshot=watched?api.snapshot:undefined,accepted=[];
  const cancel=()=>{const answer=g.cancel(),wasOpen=open;open=false;trace.last=last;trace.conflict=lastConflict;if(wasOpen)gestureEnded();return {...answer,outcome:'unchanged',edits:[]};};
  const update=(...args)=>{
   const before=capture(),answer=g.update(...args),done=conclude(answer,before,{edit:true});
   for(const edit of done.edits??[])if(edit.path)requested.add(edit.path);
   if(watched&&answer.ok)accepted.push(args.map(arg=>arg===undefined?arg:structuredClone(arg)));
   return done;
  };
  const commit=()=>{
   const top=past.at(-1),wasOpen=open,answer=g.commit();open=false;
   if(history.on&&past.at(-1)!==top)steps.set(past.at(-1),makeStep({kind:'gesture',paths:[...movedPaths(startFlat,flat()),...requested],categories:['edit']}));
   const unchanged=sameState(entryState(start),entryState(capture()));
   if(watched&&observers.size&&answer.ok&&!unchanged)emit({type:'gesture',target:targetName(api,target),options:options===undefined?undefined:structuredClone(options),updates:accepted,start:startSnapshot,stepped:history.on&&past.at(-1)!==top,historyOn:history.on});
   notify();if(wasOpen)gestureEnded();
   return {...answer,outcome:unchanged?'unchanged':'applied',edits:[]};
  };
  return {update,cancel,commit,[Symbol.dispose]:()=>{if(open)cancel();}};
 };
 return api;
};
