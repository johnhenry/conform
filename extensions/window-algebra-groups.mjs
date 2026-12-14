// Automatic groups and conditional activation for the Window Algebra adapter (constrain#26, #27).
//
// A group definition is serializable data: a predicate that says which windows belong (or an explicit list), how they are bucketed
// (by workspace, by parent), in which order, and which link they get. A condition (`when`) says when the group acts, with an
// optional second layout for when it does not. The controller reconciles the links it owns (ids `group:<group>:<bucket>`) against
// the manager's accepted state: one atomic edit per group, never touching a link it does not own, and never looping on its own output.
import {failure,readLinks,involved,MAX_COMPONENT,validLinkId} from './window-algebra-links.mjs';
const OPS=['equals','notEquals','in','startsWith','endsWith','includes','gt','gte','lt','lte','exists'];
const DOC_KIND='constrain/window-algebra/groups',DOC_VERSION=1;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=(a,b)=>a<b?-1:a>b?1:0;
const disposable=fn=>{let done=false;const stop=()=>{if(done)return;done=true;fn();};return Object.assign(()=>stop(),{dispose:stop,[Symbol.dispose]:stop,get closed(){return done;}});};
const at=(value,path)=>{let v=value;for(const key of String(path).split('.')){if(v===null||typeof v!=='object'||!Object.hasOwn(v,key))return undefined;v=v[key];}return v;};
const bad=(message,detail)=>failure('invalid-input',message,detail);
/** Check a predicate without evaluating it: `{ ok: true }` or a refusal whose `detail.path` points at the fault. A predicate is plain data (`all`, `any`, `not`, a field test, an input test or a window test) so it can be saved with a design. */
export const checkPredicate=(p,path='$')=>{
 if(!isObject(p))return bad(`${path}: a predicate is an object`,{path});
 const keys=Object.keys(p);
 const combinators=['all','any','not'].filter(k=>k in p);
 if(combinators.length){
  if(keys.length!==1)return bad(`${path}: ${combinators[0]} stands alone`,{path});
  if('not' in p)return checkPredicate(p.not,`${path}.not`);
  const list=p[combinators[0]];
  if(!Array.isArray(list))return bad(`${path}.${combinators[0]}: a list of predicates`,{path:`${path}.${combinators[0]}`});
  for(const [i,item] of list.entries()){const r=checkPredicate(item,`${path}.${combinators[0]}[${i}]`);if(!r.ok)return r;}
  return {ok:true};
 }
 const subject=['field','input','window'].filter(k=>k in p);
 if(subject.length===0||(subject.length>1&&!(subject.length===2&&'window'in p&&'field'in p)))return bad(`${path}: a test names a field, an input, or a window and field`,{path});
 const allowed=['field','input','window','op','value','hysteresis'];
 for(const key of keys)if(!allowed.includes(key))return bad(`${path}: unknown key ${JSON.stringify(key)}`,{path,key});
 if('window' in p&&(typeof p.window!=='string'||typeof p.field!=='string'))return bad(`${path}: a window test is { window, field }`,{path});
 if('input' in p&&typeof p.input!=='string')return bad(`${path}: input is a name`,{path});
 if('field' in p&&typeof p.field!=='string')return bad(`${path}: field is a name`,{path});
 if(!OPS.includes(p.op))return bad(`${path}: op is one of ${OPS.join(', ')}`,{path,op:p.op});
 if(p.op!=='exists'&&!('value' in p))return bad(`${path}: ${p.op} needs a value`,{path});
 if(p.op==='in'&&!Array.isArray(p.value))return bad(`${path}: in takes a list`,{path});
 if(['gt','gte','lt','lte'].includes(p.op)&&(typeof p.value!=='number'||!Number.isFinite(p.value)))return bad(`${path}: ${p.op} takes a finite number`,{path});
 if('hysteresis' in p&&(!['gt','gte','lt','lte'].includes(p.op)||typeof p.hysteresis!=='number'||!(p.hysteresis>=0)))return bad(`${path}: hysteresis is a number of at least 0 on gt, gte, lt or lte`,{path});
 if(['equals','notEquals','startsWith','endsWith','includes'].includes(p.op)&&isObject(p.value))return bad(`${path}: a value is a string, number, boolean or null`,{path});
 return {ok:true};
};
const leaf=(p,scope,key)=>{
 let actual;
 if('input' in p){actual=scope.inputs?.[p.input];if(actual===undefined)scope.missing.add(`input:${p.input}`);}
 else if('window' in p){
  const win=scope.state?.windows&&Object.hasOwn(scope.state.windows,p.window)?scope.state.windows[p.window]:undefined;
  if(!win)scope.missing.add(`window:${p.window}`);else{actual=at(win,p.field);}
 }else actual=at(scope.window,p.field);
 if(p.op==='exists')return actual!==undefined&&actual!==null;
 if(actual===undefined)return p.op==='notEquals';
 const {value}=p;
 switch(p.op){
  case 'equals':return actual===value;
  case 'notEquals':return actual!==value;
  case 'in':return value.includes(actual);
  case 'startsWith':return typeof actual==='string'&&typeof value==='string'&&actual.startsWith(value);
  case 'endsWith':return typeof actual==='string'&&typeof value==='string'&&actual.endsWith(value);
  case 'includes':return typeof actual==='string'?typeof value==='string'&&actual.includes(value):Array.isArray(actual)&&actual.includes(value);
  default:{
   if(typeof actual!=='number'||!Number.isFinite(actual))return false;
   const h=p.hysteresis??0,was=scope.memory?.get(key)===true;
   // A threshold with hysteresis enters at the value and leaves only past value minus (or plus) the band: a reading inside the band keeps what it was.
   let on;
   if(p.op==='gte')on=was?actual>=value-h:actual>=value;
   else if(p.op==='gt')on=was?actual>value-h:actual>value;
   else if(p.op==='lte')on=was?actual<=value+h:actual<=value;
   else on=was?actual<value+h:actual<value;
   scope.memory?.set(key,on);
   return on;
  }
 }
};
/** Evaluate a predicate against `{ window?, state?, inputs?, memory? }`. Returns `{ value, missing }`: `missing` lists the inputs and windows it needed and did not find (a test on a missing value is false, except `notEquals`). `memory` (a Map) carries hysteresis between calls. The same scope gives the same answer. */
export const evaluatePredicate=(p,scope={},path='$')=>{
 const checked=checkPredicate(p);
 if(!checked.ok)throw Object.assign(new TypeError(checked.message),{reason:checked.reason,category:checked.category,detail:checked.detail});
 const s={...scope,missing:new Set()};
 const go=(q,where)=>{
  if('all' in q)return q.all.every((x,i)=>go(x,`${where}.all[${i}]`));
  if('any' in q)return q.any.some((x,i)=>go(x,`${where}.any[${i}]`));
  if('not' in q)return !go(q.not,`${where}.not`);
  return leaf(q,s,where);
 };
 // Every branch is evaluated (so memory and `missing` do not depend on short-circuiting).
 const full=(q,where)=>{
  if('all' in q){const r=q.all.map((x,i)=>full(x,`${where}.all[${i}]`));return r.every(Boolean);}
  if('any' in q){const r=q.any.map((x,i)=>full(x,`${where}.any[${i}]`));return r.some(Boolean);}
  if('not' in q)return !full(q.not,`${where}.not`);
  return leaf(q,s,where);
 };
 void go;
 return {value:full(p,path),missing:[...s.missing].sort()};
};
const LINK_KEYS=['axis','order','gap','size','align','span'];
const specOf=link=>link&&Object.fromEntries(LINK_KEYS.filter(k=>link[k]!==undefined).map(k=>[k,link[k]]));
const fullSpec=spec=>({axis:'x',order:'logical',gap:0,size:'width',align:'start',...specOf(spec)});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=s=>{let h=5381;for(const ch of s)h=((h<<5)+h+ch.charCodeAt(0))>>>0;return h.toString(36);};
const bucketId=(group,key)=>{const k=/^[\w.-]{1,40}$/.test(key)?key:`${key.replace(/[^\w.-]/g,'_').slice(0,24)}~${hash(key)}`;return `group:${group}:${k}`;};
const GROUP_KEYS=['id','match','members','groupBy','order','link','otherwise','when','release','minMembers','overflow','priority','exclude','missing'];
const normalize=def=>{
 if(!isObject(def))return bad('A group definition is an object');
 for(const key of Object.keys(def))if(!GROUP_KEYS.includes(key))return bad(`Unknown group option ${JSON.stringify(key)}`,{option:key});
 if(!validLinkId(def.id)||def.id.includes(':')||def.id.length>40)return bad('A group needs an id of 1 to 40 characters without a colon',{option:'id'});
 if((def.match===undefined)===(def.members===undefined))return bad('A group has either match (a predicate or a function) or members (window IDs)',{option:'match'});
 let portable=true;const nonportable=[];
 if(def.match!==undefined){
  if(typeof def.match==='function'){portable=false;nonportable.push('match');}
  else{const r=checkPredicate(def.match);if(!r.ok)return {...r,detail:{...r.detail,option:'match'}};}
 }
 if(def.members!==undefined&&(!Array.isArray(def.members)||!def.members.every(m=>typeof m==='string'&&m)))return bad('members is a list of window IDs',{option:'members'});
 if(def.when!==undefined){
  if(typeof def.when==='function'){portable=false;nonportable.push('when');}
  else{const r=checkPredicate(def.when);if(!r.ok)return {...r,detail:{...r.detail,option:'when'}};}
 }
 const groupBy=def.groupBy??'none';
 if(!(['none','workspace','parent'].includes(groupBy)||(isObject(groupBy)&&typeof groupBy.field==='string')))return bad('groupBy is "none", "workspace", "parent" or { field }',{option:'groupBy'});
 const order=def.order??'id';
 if(!(['id','title','created'].includes(order)))return bad('order is "id", "title" or "created" (a position would reorder the group as it moves)',{option:'order'});
 const release=def.release??'keep';
 if(!['keep','restore'].includes(release))return bad('release is "keep" or "restore"',{option:'release'});
 const overflow=def.overflow??'truncate';
 if(!['truncate','skip'].includes(overflow))return bad('overflow is "truncate" or "skip"',{option:'overflow'});
 const minMembers=def.minMembers??2;
 if(!Number.isInteger(minMembers)||minMembers<2||minMembers>MAX_COMPONENT)return bad(`minMembers is an integer from 2 to ${MAX_COMPONENT}`,{option:'minMembers'});
 const priority=def.priority??0;
 if(typeof priority!=='number'||!Number.isFinite(priority))return bad('priority is a number',{option:'priority'});
 const missing=def.missing??'inactive';
 if(!['inactive','hold'].includes(missing))return bad('missing is "inactive" or "hold"',{option:'missing'});
 const exclude=def.exclude??[];
 if(!Array.isArray(exclude)||!exclude.every(m=>typeof m==='string'))return bad('exclude is a list of window IDs',{option:'exclude'});
 const link=specOf(def.link??{});
 if(link.span!==undefined||def.otherwise?.span!==undefined)return bad('A group link does not take span',{option:'link'});
 const probe=(spec,option)=>{
  const r=spec===null?{ok:true}:(()=>{const c=failureFree(spec);return c;})();
  return r.ok?null:{...r,detail:{...r.detail,option}};
 };
 const problem=probe(link,'link')??(def.otherwise!==undefined?probe(def.otherwise,'otherwise'):null);
 if(problem)return problem;
 const clean={id:def.id,...(def.match!==undefined?{match:def.match}:{members:[...def.members]}),groupBy,order,link,...(def.otherwise!==undefined?{otherwise:def.otherwise===null?null:specOf(def.otherwise)}:{}),...(def.when!==undefined?{when:def.when}:{}),release,minMembers,overflow,priority,exclude:[...exclude],missing};
 return {ok:true,group:clean,portable,nonportable};
};
import {checkLink} from './window-algebra-links.mjs';
const failureFree=spec=>{
 const c=checkLink({id:'probe',members:['a','b'],...spec});
 return c.ok?c:c;
};
/** Create the group controller for a manager and its link connection.
 *  Options: `schedule(task)` says when a coalesced reconcile runs (default: a microtask); `inputs` are the starting external inputs. */
export const createGroups=(wm,connection,options={})=>{
 if(!wm||typeof wm.subscribe!=='function'||typeof wm.getState!=='function')throw new TypeError('createGroups needs a Window Algebra manager');
 if(!connection||typeof connection.import!=='function')throw new TypeError('createGroups needs the connection from floatingWindows(...).connect(wm)');
 const schedule=options.schedule??(task=>queueMicrotask(task));
 let closed=false,scheduled=false,reconciling=false;
 const defs=new Map(),exclusions=new Set(),dismissed=new Set(),suspended=new Set();
 const memory=new Map(),active=new Map(),statuses=new Map(),restore=new Map(),failedKey=new Map(),lastMode=new Map();
 let inputs={...(options.inputs??{})};
 const listeners=new Set();
 const state=()=>wm.getState();
 const exclusionKey=(window,group)=>`${group??'*'}|${window}`;
 const owned=(links,gid)=>links.filter(l=>l.id.startsWith(`group:${gid}:`));
 const value=(win,groupBy)=>groupBy==='workspace'?win.workspace:groupBy==='parent'?win.parent:groupBy==='none'?'all':win[groupBy.field];
 const matches=(def,st,id)=>{
  if(def.members)return def.members.includes(id);
  const win=st.windows[id];
  if(typeof def.match==='function'){try{return def.match(win,st)===true;}catch{return false;}}
  return evaluatePredicate(def.match,{window:win,state:st}).value;
 };
 const eligibleWindow=(st,id)=>{const w=st.windows[id];return w&&w.role==='window'&&w.status!=='minimized';};
 /** The decision for one group: is it active, who belongs, in which buckets. */
 const plan=(def,st,claimed)=>{
  const gid=def.id;
  let on=true,condition={value:true,missing:[]};
  if(def.when!==undefined){
   const mem=memory.get(gid)??new Map();memory.set(gid,mem);
   if(typeof def.when==='function'){let v=false;try{v=def.when({inputs,state:st})===true;}catch{v=false;}condition={value:v,missing:[]};}
   else condition=evaluatePredicate(def.when,{inputs,state:st,memory:mem});
   on=condition.value;
   if(condition.missing.length&&def.missing==='hold'&&active.has(gid))on=active.get(gid);
  }
  const ordered=Object.keys(st.windows).filter(id=>!exclusions.has(exclusionKey(id,gid))&&!exclusions.has(exclusionKey(id))&&!def.exclude.includes(id)&&!claimed.has(id)&&matches(def,st,id)&&eligibleWindow(st,id));
  const buckets=new Map();
  for(const id of ordered){
   const win=st.windows[id],raw=value(win,def.groupBy),key=raw===null||raw===undefined?'none':String(raw);
   if(!buckets.has(key))buckets.set(key,[]);
   buckets.get(key).push(id);
  }
  const created=id=>{const list=st.workspaces?.[st.windows[id].workspace]?.windows??[];const i=list.indexOf(id);return i<0?Infinity:i;};
  const compare=def.order==='title'?(a,b)=>text(st.windows[a].title??'',st.windows[b].title??'')||text(a,b):def.order==='created'?(a,b)=>created(a)-created(b)||text(a,b):text;
  const out=[];
  for(const [key,ids] of [...buckets].sort((a,b)=>text(a[0],b[0]))){
   ids.sort(compare);
   const info={key,id:bucketId(gid,key),all:ids,members:ids,left:[]};
   if(ids.length>MAX_COMPONENT){
    if(def.overflow==='skip'){info.members=[];info.left=ids.map(id=>({id,reason:'limit-exceeded'}));info.state='limited';}
    else{info.members=ids.slice(0,MAX_COMPONENT);info.left=ids.slice(MAX_COMPONENT).map(id=>({id,reason:'limit-exceeded'}));info.state='limited';}
   }
   out.push(info);
  }
  return {on,condition,buckets:out};
 };
 const announce=()=>{const s=api.status();for(const l of [...listeners])l(s);};
 /** One group, atomically: the owned links are replaced by what the group wants now; links the group does not own are carried over untouched. */
 const apply=(def,st,decision,dry=false)=>{
  const gid=def.id;
  const links=readLinks(st).links;
  const mine=owned(links,gid),others=links.filter(l=>!mine.includes(l));
  const desired=new Map();
  const wanted=decision.on?def.link:def.otherwise===undefined?null:def.otherwise;
  for(const b of decision.buckets){
   if(dismissed.has(`${gid}|${b.key}`))continue;
   if(b.members.length<def.minMembers){if(b.state!=='limited')b.state=b.all.length?'singleton':'empty';continue;}
   if(wanted===null||wanted===undefined)continue;
   desired.set(b.id,{bucket:b,spec:wanted});
  }
  const next=[];
  const changes=[];
  for(const old of mine){
   const want=desired.get(old.id);
   if(!want){changes.push({group:gid,link:old.id,change:'removed',members:[...old.members]});continue;}
   const prior=lastMode.get(old.id);
   const mode=decision.on?'active':'inactive';
   // The group's own options are reapplied when its layout switches; otherwise whatever the owner edited (a gap, a size) stays.
   let reapply;
   if(prior!==undefined)reapply=prior!==mode;
   else{
    const cur=fullSpec(old),a=fullSpec(def.link),o=def.otherwise?fullSpec(def.otherwise):undefined;
    reapply=decision.on?o!==undefined&&same(cur,o)&&!same(cur,a):o!==undefined&&same(cur,a)&&!same(cur,o);
   }
   const record={...old,members:want.bucket.members,...(reapply?fullSpec(want.spec):{})};
   delete record.span;
   const changed=!same(record.members,old.members)||!same(fullSpec(record),fullSpec(old));
   if(changed)changes.push({group:gid,link:old.id,change:'updated',members:[...record.members],...(!same(record.members,old.members)?{joined:record.members.filter(m=>!old.members.includes(m)),left:old.members.filter(m=>!record.members.includes(m))}:{})});
   next.push(record);desired.delete(old.id);
  }
  for(const [id,want] of desired){
   next.push({id,members:want.bucket.members,...fullSpec(want.spec),enabled:true});
   changes.push({group:gid,link:id,change:'added',members:[...want.bucket.members]});
  }
  if(!changes.length)return {ok:true,outcome:'unchanged',changes,next};
  const full=[...others,...next];
  const doc={kind:'constrain/window-algebra/links',version:2,links:full.map(l=>({id:l.id,members:[...l.members],axis:l.axis,order:l.order,gap:l.gap,size:l.size,align:l.align,enabled:l.enabled,...(l.span?.length?{span:[...l.span]}:{})}))};
  const placeIds=changes.filter(c=>c.change!=='removed').map(c=>c.link);
  const out=connection.import(doc,{mode:'replace',only:placeIds,history:false,name:'Update groups',dryRun:dry});
  return {...out,changes,next};
 };
 const reconcile=()=>{
  if(closed)return failure('disposed','This group controller was disposed');
  if(connection.closed)return failure('disposed','The connection was disposed');
  if(connection.bypass.active)return {ok:true,outcome:'deferred',changes:[],groups:api.status()};
  reconciling=true;
  const changes=[];
  try{
   const st0=state(),claimed=new Set();
   const order=[...defs.values()].sort((a,b)=>b.priority-a.priority);
   // Decide every group first (the higher priority claims windows), then apply the ones that only shrink before the ones that grow, so a window a group gives up is free when another takes it.
   const decisions=new Map(),links0=readLinks(st0).links;
   for(const def of order){
    if(suspended.has(def.id))continue;
    const decision=plan(def,st0,claimed);
    for(const b of decision.buckets)for(const id of b.members)claimed.add(id);
    decisions.set(def.id,decision);
   }
   const grows=def=>{
    const decision=decisions.get(def.id);if(!decision)return false;
    const had=new Set(owned(links0,def.id).flatMap(l=>l.members));
    return decision.on&&decision.buckets.some(b=>b.members.length>=def.minMembers&&b.members.some(id=>!had.has(id)));
   };
   const sequence=[...order.filter(d=>!grows(d)),...order.filter(grows)];
   for(const def of sequence){
    const gid=def.id;
    if(suspended.has(gid)){statuses.set(gid,{...(statuses.get(gid)??{}),state:'suspended'});continue;}
    const decision=decisions.get(gid);
    const was=active.get(gid);
    const st=state();
    const key=JSON.stringify([decision.on,decision.buckets.map(b=>[b.id,b.members]),defs.get(gid).link,defs.get(gid).otherwise,inputs]);
    const cur=readLinks(st).links;
    let out;
    if(failedKey.get(gid)===key)out={ok:false,...(statuses.get(gid)?.failure??{}),replayed:true};
    else{
     // The window placements a release restores are the ones from just before this group first acted.
     const before=Object.fromEntries(decision.buckets.flatMap(b=>b.members).map(id=>[id,{...st.windows[id].placement}]));
     out=apply(def,st,decision);
     if(out.ok){
      failedKey.delete(gid);
      if(decision.on&&was!==true&&out.changes.some(c=>c.change!=='removed'))restore.set(gid,before);
      let restored=[],restoreFailed=[];
      if(!decision.on&&was===true&&def.release==='restore'&&restore.has(gid)){
       for(const [id,rect] of Object.entries(restore.get(gid))){
        if(!st.windows[id]||wm.getState().windows[id]===undefined)continue;
        const r=wm.dispatch({type:'window/resize',id,...rect,bypass:['constrain/links'],history:false});
        (r.ok?restored:restoreFailed).push(id);
       }
       restore.delete(gid);
      }
      if(decision.on!==was)changes.push({group:gid,change:decision.on?'activated':'released',geometry:decision.on?'placed':def.release==='restore'?'restored':'retained',...(restored.length?{restored}:{}),...(restoreFailed.length?{restoreFailed}:{})});
      active.set(gid,decision.on);
      const mode=decision.on?'active':'inactive';
      for(const c of out.changes)if(c.change!=='removed')lastMode.set(c.link,mode);
      for(const l of out.next??[])lastMode.set(l.id,mode);
      changes.push(...out.changes);
      statuses.set(gid,{state:decision.on?'active':'inactive',active:decision.on,condition:decision.condition,buckets:decision.buckets.map(b=>({key:b.key,link:b.id,members:b.members,left:b.left,state:b.members.length>=def.minMembers?(b.state==='limited'?'limited':'linked'):b.state??'empty'})),...(statuses.get(gid)?.state==='unstable'?{}:{})});
      continue;
     }
     failedKey.set(gid,key);
    }
    // A refusal keeps the group exactly as it was and says what prevented the change.
    const failureInfo={reason:out.reason,category:out.category,message:out.message,detail:out.detail};
    statuses.set(gid,{state:'failed',active:was===true,condition:decision.condition,failure:failureInfo,blockedBy:out.detail?.blockedBy??[],buckets:decision.buckets.map(b=>({key:b.key,link:b.id,members:cur.find(l=>l.id===b.id)?.members??[],left:b.members.map(id=>({id,reason:out.reason})),state:'blocked'}))});
   }
   // Groups that were unregistered are no longer asked; nothing else changes.
  }finally{reconciling=false;}
  announce();
  return {ok:true,outcome:changes.length?'applied':'unchanged',changes,groups:api.status()};
 };
 const queue=()=>{
  if(scheduled||closed)return;
  scheduled=true;
  schedule(()=>{scheduled=false;if(!closed)reconcile();});
 };
 const unsubscribe=wm.subscribe(()=>{if(!reconciling)queue();});
 const unbypass=connection.bypass.subscribe(active=>{if(!active)queue();});
 const api={
  get closed(){return closed;},
  /** Register a group (or replace the one with the same id) and reconcile. */
  define(definition){
   if(closed)return failure('disposed','This group controller was disposed');
   const norm=normalize(definition);
   if(!norm.ok)return norm;
   const g=norm.group;
   defs.set(g.id,{...g,portable:norm.portable,nonportable:norm.nonportable});
   failedKey.delete(g.id);memory.delete(g.id);
   const out=reconcile();
   return {...out,ok:out.ok,group:g.id,portable:norm.portable,nonportable:norm.nonportable};
  },
  /** Remove a group's definition. Its links are removed too (`links: 'remove'`, default) or left as ordinary links (`'keep'`, their ids no longer start with `group:`: they are renamed to `kept:<id>`). One undo-free step like every reconcile. */
  undefine(id,{links:what='remove'}={}){
   if(closed)return failure('disposed','This group controller was disposed');
   if(!defs.has(id))return failure('unknown-group',`No group named ${JSON.stringify(id)}`,{id});
   const st=state(),mine=owned(readLinks(st).links,id);
   defs.delete(id);active.delete(id);statuses.delete(id);memory.delete(id);restore.delete(id);failedKey.delete(id);suspended.delete(id);
   if(!mine.length){announce();return {ok:true,outcome:'unchanged',removed:[]};}
   const all=readLinks(st).links;
   const rest=what==='keep'?all.map(l=>mine.includes(l)?{...l,id:`kept:${l.id.slice(6)}`.slice(0,96)}:l):all.filter(l=>!mine.includes(l));
   const doc={kind:'constrain/window-algebra/links',version:2,links:rest.map(l=>({id:l.id,members:[...l.members],axis:l.axis,order:l.order,gap:l.gap,size:l.size,align:l.align,enabled:l.enabled,...(l.span?.length?{span:[...l.span]}:{})}))};
   reconciling=true;
   let out;try{out=connection.import(doc,{mode:'replace',place:false,history:false,name:'Remove group'});}finally{reconciling=false;}
   announce();
   return out.ok?{ok:true,outcome:'applied',removed:what==='remove'?mine.map(l=>l.id):[],kept:what==='keep'?rest.filter(l=>l.id.startsWith('kept:')).map(l=>l.id):[]}:out;
  },
  /** Stop acting without forgetting: the group's links are disabled, membership changes are ignored, and nothing moves. `resume` reconciles again. */
  suspend(id){
   if(!defs.has(id))return failure('unknown-group',`No group named ${JSON.stringify(id)}`,{id});
   suspended.add(id);
   const st=state(),all=readLinks(st).links,mine=owned(all,id).filter(l=>l.enabled);
   if(mine.length){
    const doc={kind:'constrain/window-algebra/links',version:2,links:all.map(l=>({id:l.id,members:[...l.members],axis:l.axis,order:l.order,gap:l.gap,size:l.size,align:l.align,enabled:mine.includes(l)?false:l.enabled,...(l.span?.length?{span:[...l.span]}:{})}))};
    reconciling=true;try{connection.import(doc,{mode:'replace',place:false,history:false,name:'Suspend group'});}finally{reconciling=false;}
   }
   statuses.set(id,{...(statuses.get(id)??{}),state:'suspended',active:false});announce();
   return {ok:true,outcome:'applied',suspended:id};
  },
  resume(id){
   if(!defs.has(id))return failure('unknown-group',`No group named ${JSON.stringify(id)}`,{id});
   if(!suspended.delete(id))return {ok:true,outcome:'unchanged'};
   // Re-enable the owned links first (they were disabled by the suspension), then reconcile.
   const st=state(),all=readLinks(st).links,mine=owned(all,id).filter(l=>!l.enabled);
   if(mine.length){
    const doc={kind:'constrain/window-algebra/links',version:2,links:all.map(l=>({id:l.id,members:[...l.members],axis:l.axis,order:l.order,gap:l.gap,size:l.size,align:l.align,enabled:mine.includes(l)?true:l.enabled,...(l.span?.length?{span:[...l.span]}:{})}))};
    reconciling=true;try{connection.import(doc,{mode:'replace',place:false,history:false,name:'Resume group'});}finally{reconciling=false;}
   }
   failedKey.delete(id);
   return reconcile();
  },
  /** Keep a window out of one group (or all groups). */
  exclude(window,{group}={}){
   if(typeof window!=='string'||!window)return bad('exclude takes a window id');
   exclusions.add(exclusionKey(window,group));return reconcile();
  },
  include(window,{group}={}){exclusions.delete(exclusionKey(window,group));return reconcile();},
  /** The owner removed an owned link on purpose: do not recreate it until its membership changes (or `undismiss`). Removes it now. */
  dismiss(id,bucket){
   const def=defs.get(id);if(!def)return failure('unknown-group',`No group named ${JSON.stringify(id)}`,{id});
   dismissed.add(`${id}|${bucket}`);return reconcile();
  },
  undismiss(id,bucket){dismissed.delete(`${id}|${bucket}`);return reconcile();},
  /** Give the controller external inputs for conditions (a stage width, a breakpoint name). An identical value does nothing. Returns whether anything changed. */
  setInputs(patch){
   if(!isObject(patch))throw new TypeError('setInputs takes an object');
   let changed=false;
   for(const [k,v] of Object.entries(patch)){
    if(v===undefined){if(k in inputs){delete inputs[k];changed=true;}}
    else if(!Object.is(inputs[k],v)){inputs[k]=v;changed=true;}
   }
   if(changed)queue();
   return changed;
  },
  get inputs(){return Object.freeze({...inputs});},
  reconcile,
  /** Run a scheduled reconcile now. */
  flush(){scheduled=false;return reconcile();},
  /** Forget a failed attempt and try again. */
  retry(id){if(id===undefined)failedKey.clear();else failedKey.delete(id);return reconcile();},
  get(id){const d=defs.get(id);return d&&Object.freeze({...d});},
  get groups(){return [...defs.keys()];},
  /** Where each group stands: active or not and why, its buckets (members, who was left out and why), and, after a refusal, what prevented the change. */
  status(id){
   if(id!==undefined)return statuses.get(id);
   return Object.fromEntries([...defs.keys()].map(g=>[g,statuses.get(g)??{state:'new'}]));
  },
  /** The definitions as a versioned document of plain data. A group built from a function (`match` or `when`) cannot be saved: it is listed under `nonportable` and left out (`strict: true` refuses instead). */
  export({strict=false}={}){
   const portable=[...defs.values()].filter(d=>d.portable),skipped=[...defs.values()].filter(d=>!d.portable);
   if(strict&&skipped.length)return failure('nonportable',`Groups built from a function cannot be saved: ${skipped.map(d=>d.id).join(', ')}`,{groups:skipped.map(d=>({id:d.id,options:d.nonportable}))});
   const strip=({portable:_p,nonportable:_n,...rest})=>rest;
   return {kind:DOC_KIND,version:DOC_VERSION,groups:portable.map(strip),exclusions:[...exclusions].sort(),dismissed:[...dismissed].sort(),nonportable:skipped.map(d=>({id:d.id,options:d.nonportable}))};
  },
  /** Register the groups of an exported document (replacing groups with the same ids). Nothing is registered unless every group is valid. */
  import(doc){
   if(!isObject(doc)||doc.kind!==DOC_KIND||!Array.isArray(doc.groups))return failure('malformed','Not a groups document');
   if(!Number.isInteger(doc.version))return failure('malformed','A groups document has an integer version');
   if(doc.version>DOC_VERSION)return failure('future-version',`Groups document version ${doc.version} was saved by a newer release`,{version:doc.version});
   if(doc.version<1)return failure('unsupported-version',`Groups document version ${doc.version} is not readable`,{version:doc.version});
   const checked=doc.groups.map(normalize),badOne=checked.find(c=>!c.ok);
   if(badOne)return badOne;
   for(const c of checked)defs.set(c.group.id,{...c.group,portable:true,nonportable:[]});
   for(const key of doc.exclusions??[])if(typeof key==='string')exclusions.add(key);
   for(const key of doc.dismissed??[])if(typeof key==='string')dismissed.add(key);
   failedKey.clear();
   return {...reconcile(),groups:api.status()};
  },
  subscribe(listener){listeners.add(listener);return disposable(()=>listeners.delete(listener));},
  /** Stop reconciling. The links stay with the workspace (the controller's definitions were the only thing that owned them). */
  dispose(){if(closed)return;closed=true;unsubscribe();unbypass();listeners.clear();defs.clear();},
  [Symbol.dispose](){api.dispose();},
 };
 for(const key of Object.keys(api))void key;
 void involved;
 return api;
};
