import {inspection} from './inspection.mjs';
import {fixed,read} from './expressions.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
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
export const lifecycle=(api,{capture,restore,past,future,remember,idle,attempt,result,from,trace,replay,evaluate})=>{
 const initial=capture(),listeners=new Set(),labels=new WeakMap();
 const entryState=entry=>entry.state??entry;
 const idsOf=handle=>typeof handle==='string'?[handle]:handle?.ids;
 const has=handle=>{
  const ids=idsOf(handle),rules=api.snapshot.rules;
  return Array.isArray(ids)&&ids.length>0&&ids.every(id=>rules.some(r=>r.id===id));
 };
 const inspect=target=>inspection(api,target,evaluate);
 Object.defineProperties(api,{
  rules:{get:()=>api.snapshot.rules},
  canReset:{get:()=>!same(entryState(initial),entryState(capture()))},
  undoLabel:{get:()=>labels.get(past.at(-1))??null},
  redoLabel:{get:()=>labels.get(future.at(-1))??null}
 });
 let batch,notifying=false;
 const guard=()=>{if(notifying)throw new Error('Cannot mutate during notification');idle();};
 const subscribe=(target,listener)=>{
  const whole=listener===undefined;
  if(whole)listener=target;
  if(typeof listener!=='function')throw new TypeError('Provide a listener');
  const get=()=>whole?api.values:api.value(target);
  let previous=get();
  const send=()=>{
   let next;
   try{next=get();}catch{next=undefined;}
   if(same(previous,next))return;
   previous=next;listener(whole?api.values:next);
  };
  listeners.add(send);
  return ()=>{listeners.delete(send);};
 };
 const notify=()=>{
  notifying=true;
  try{for(const send of [...listeners])if(listeners.has(send)){
   try{send();}catch(error){if(globalThis.reportError)globalThis.reportError(error);else console.error(error);}
  }}finally{notifying=false;}
 };
 const run=(fn,simulating,{name}={})=>{
  guard();
  if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>128))throw new TypeError('Invalid transaction name');
  if(batch||typeof fn!=='function'||fn.constructor?.name==='AsyncFunction')throw new TypeError('Use a synchronous, non-nested callback');
  const before=capture(),undo=past.slice(),redo=future.slice(),last=trace.last;
  batch={original:api.values};let commit=false;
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
   if(batch.failure)return {...batch.failure,values:batch.original};
   const answer=result();commit=!simulating;return answer;
  }finally{
   open=false;batch=undefined;past.splice(0,past.length,...undo);future.splice(0,future.length,...redo);
   if(commit){remember(before);if(name&&past.at(-1)===before)labels.set(before,name);notify();}
   else{restore(before);trace.last=last;}
  }
 };
 const toggle=(handle,disabled)=>attempt(d=>{
  const ids=idsOf(handle);
  if(!Array.isArray(ids)||!ids.length)throw new TypeError('Unknown rule handle');
  if(disabled===undefined)disabled=ids.every(id=>!d.rules.find(r=>r.id===id)?.disabled);
  for(const id of ids){
   const rule=d.rules.find(r=>r.id===id);
   if(!rule)throw new TypeError('Unknown rule handle');
   if(disabled)rule.disabled=true;else delete rule.disabled;
  }
 });
 Object.assign(api,{
  subscribe,observe:(...args)=>({[Symbol.dispose]:subscribe(...args)}),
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
  transaction:(fn,options)=>run(fn,false,options),simulate:fn=>run(fn,true),
  reset:()=>{const before=capture();restore(initial);remember(before);return result();},
  disable:h=>toggle(h,true),enable:h=>toggle(h,false),
  explain:target=>{
   const accepted=api.value(target),e=read(typeof target==='string'?api.variable(target):target);
   const last=trace.last;
   const index=last?.edits.findIndex(([x])=>same(x.tree,e.tree)&&x.constant===e.constant&&same(x.terms,e.terms))??-1;
   const requested=index<0?null:last.edits[index][1],limitedBy=[];
   if(requested!==null&&Math.abs(accepted-requested)>1e-6){
    for(const rule of last.draft.rules){
     if(rule.disabled)continue;
     try{
      const value=replay({...last.draft,rules:last.draft.rules.filter(r=>r!==rule)},last.edits,e);
      if(Math.abs(value-requested)+1e-6<Math.abs(accepted-requested))limitedBy.push(rule.name??rule.id);
     }catch{/* A rejected counterfactual supplies no evidence. */}
    }
   }
   return {requested,accepted,limitedBy};
  }
 });
 for(const key of ['edit','add','remove','replace','resize','addObject','deleteObject','enable','disable','toggle','clear','undo','redo','reset']){
  const mutate=api[key];if(!mutate)continue;
  api[key]=(...args)=>{
   guard();
   if(batch&&['undo','redo'].includes(key))throw new Error('History is unavailable in a transaction');
   const label=key==='undo'?api.undoLabel:key==='redo'?api.redoLabel:null;
   const answer=mutate(...args);
   if(label)labels.set((key==='undo'?future:past).at(-1),label);
   if(!answer.ok){if(batch)batch.failure??=answer;return answer;}
   if(key!=='edit')trace.last=undefined;
   if(!batch)notify();
   return answer;
  };
 }
 const begin=api.beginEdit;
 api.beginEdit=target=>{
  guard();if(batch)throw new Error('Gestures require a separate commit');
  const last=trace.last,g=begin(target);
  let open=true;
  const cancel=()=>{const answer=g.cancel();open=false;trace.last=last;return answer;};
  return {update:g.update,cancel,commit:()=>{const answer=g.commit();open=false;notify();return answer;},[Symbol.dispose]:()=>{if(open)cancel();}};
 };
 return api;
};
