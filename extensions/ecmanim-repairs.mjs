// Reversible placement repairs and explanations of infeasible compositions (constrain#32).
//
// A composition is authored data: measured items, a safe area and named entries (pins, relative gaps, containment or your own rule builders).
// `inspect` solves it and says what holds, what limits it and what is still wrong. `suggest` ranks candidate repairs, each one a list of
// small data operations that is previewed on a copy and never applied by itself. `accept` applies one only if the composition has not changed
// since it was suggested; `restore` goes back. Detection, authored exceptions (`ignore`, `allowOverlap`) and solving are independent.
import {above,below,leftOf,rightOf} from '../model/recipes.mjs';
import {diffSnapshots} from '../model/index.mjs';
import {createScene,failure,caught,categoryOf,fingerprintOf} from './ecmanim-scene.mjs';
import {checkPlacements,placeAround} from './ecmanim-placement.mjs';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const isRect=r=>r&&typeof r==='object'&&['x','y','width','height'].every(k=>finite(r[k]));
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
const RELATIVE={above,below,leftOf,rightOf};
const COST={'shrink-gap':1,translate:0,'release-axis':2,unpin:3,relax:2,widen:4,variant:5,wrap:5,reflow:5,drop:6};
const eps=1e-6;
// A model diff (#18) of two solved compositions with the layout's object names (`o1`, `o2`, ...) replaced by item ids. When the movable items differ (a dropped item renumbers the
// rest), the layouts are not comparable and only the membership change is reported.
const changesOf=(before,after)=>{
 const a=before?.internals,b=after?.internals;
 if(!a||!b)return {ok:false,reason:'unavailable',message:'One side did not solve, so there is nothing to compare'};
 const same=a.ids.length===b.ids.length&&a.ids.every((id,i)=>id===b.ids[i]);
 if(!same)return {ok:true,empty:false,membership:{removed:a.ids.filter(id=>!b.ids.includes(id)),added:b.ids.filter(id=>!a.ids.includes(id))},paths:[],values:[],rules:{}};
 const d=diffSnapshots(a.snapshot,b.snapshot);
 if(!d.ok)return {ok:false,reason:d.reason,message:d.message};
 const text=JSON.stringify(d.diff).replace(/\bo(\d+)\b/g,(m,n)=>a.ids[n-1]!==undefined?JSON.stringify(a.ids[n-1]).slice(1,-1):m);
 return {ok:true,...JSON.parse(text)};
};

const idsOfSpec=(spec,extra)=>{
 if(typeof spec==='function')return [...(extra??[])];
 if(spec.kind==='pin'||spec.kind==='contain')return [spec.id];
 return [spec.item,spec.anchor];
};
const checkSpec=spec=>{
 if(typeof spec==='function')return;
 if(!spec||typeof spec!=='object')bad('invalid-input','An entry is a function or a declarative spec');
 if(spec.kind==='pin'){if(typeof spec.id!=='string'||!spec.at||typeof spec.at!=='object'||!Object.keys(spec.at).length)bad('invalid-input','pin needs id and at');return;}
 if(spec.kind==='contain'){if(typeof spec.id!=='string'||!isRect(spec.region))bad('invalid-input','contain needs id and a region rectangle');return;}
 if(!RELATIVE[spec.kind]||typeof spec.item!=='string'||typeof spec.anchor!=='string'||(spec.gap!==undefined&&!finite(spec.gap)))bad('invalid-input','Unknown entry kind; use pin, contain, above, below, leftOf, rightOf or a function');
};
const buildOf=entry=>scene=>{
 const s=entry.spec,opt={name:entry.name,...(entry.strength?{strength:entry.strength}:{})};
 if(typeof s==='function')return s(scene,{name:entry.name});
 if(s.kind==='pin')return scene.pinRules(s.id,s.at,{name:entry.name});
 if(s.kind==='contain')return scene.contain(s.id,s.region,opt);
 return RELATIVE[s.kind](scene.ref(s.item),scene.ref(s.anchor),{gap:s.gap??0,...opt});
};
const portable=spec=>typeof spec!=='function';

const normalizeEntry=(name,spec,options={})=>{
 if(typeof name!=='string'||!name||name.length>96)bad('invalid-input','An entry needs a name of at most 96 characters');
 checkSpec(spec);
 const relax=(options.relax??[]).map(r=>{
  if(!r||typeof r.id!=='string')bad('invalid-input','A relaxation needs an id');
  if(r.spec!==null&&r.spec!==undefined)checkSpec(r.spec);
  return {id:r.id,label:r.label??r.id,spec:r.spec??null,cost:finite(r.cost)?r.cost:COST.relax};
 });
 return {name,spec,role:options.role??(typeof spec==='function'?'rule':spec.kind==='pin'?'pin':spec.kind==='contain'?'contain':'gap'),strength:options.strength,
  enabled:options.enabled!==false,locked:!!options.locked,minGap:finite(options.minGap)?options.minGap:0,relax,ids:options.ids?[...options.ids]:idsOfSpec(spec,options.ids)};
};

/** Create an authored composition that can be inspected, explained and repaired.
 * Options: the scene options (`frame`, `safe`, `space`, `items`), `entries` (`[{ name, spec, role, locked, minGap, relax }]`),
 * `allowOverlap` (pairs allowed to overlap), `repairs` (`widen: [{ name, safe }]`, `wrap`/`variants` fallbacks, `drop` ids, `approve`).
 * @example const comp=createComposition({frame,items,entries:[{name:'title-pin',spec:{kind:'pin',id:'Title',at:{y:3}}}]});
 */
export const createComposition=(options={})=>{
 const {frame,items,safe=frame,space,entries=[],allowOverlap=[],ignore=[],dropped=[],repairs={}}=options;
 if(!isRect(frame)||!Array.isArray(items))bad('invalid-input','A composition needs a frame and items');
 const policy={widen:(repairs.widen??[]).map(w=>{if(typeof w?.name!=='string'||!isRect(w.safe))bad('invalid-input','A widening needs a name and a safe rectangle');return {name:w.name,safe:copy(w.safe)};}),
  wrap:(repairs.wrap??[]).map(w=>{if(typeof w?.id!=='string'||!isRect(w.rect))bad('invalid-input','A wrap fallback needs an id and a rectangle');return {id:w.id,name:w.name??'wrapped',rect:copy(w.rect),policy:w.policy==='variant'?'variant':'reflow'};}),
  drop:[...(repairs.drop??[])],approve:[...(repairs.approve??[])]};
 for(const [i,pair] of allowOverlap.entries())if(!Array.isArray(pair)||pair.length!==2||pair.some(id=>typeof id!=='string'||!id))bad('invalid-input',`allowOverlap[${i}] must be a pair of ids`,{index:i});
 if(!Array.isArray(dropped)||dropped.some(id=>!items.some(i=>i.id===id)))bad('invalid-input','dropped lists ids of items');
 let counter=0,revision=0;
 const fresh=()=>++revision;
 let state={revision:fresh(),frame:copy(frame),safe:copy(safe),safeName:'safe',space,items:items.map(i=>({...i,rect:i.rect&&isRect(i.rect)?copy(i.rect):i.rect})),entries:[],
  allowOverlap:allowOverlap.map(p=>[...p]),ignore:ignore.map(i=>({...i})),dropped:[...dropped]};
 const seenNames=new Set();
 for(const e of entries){const n=normalizeEntry(e.name,e.spec,e);if(seenNames.has(n.name))bad('invalid-input',`Duplicate entry ${n.name}`);seenNames.add(n.name);state.entries.push(n);}
 const history=[],visited=new Set(),rejected=new Set(),candidates=new Map();
 let accepted=null;
 const key=st=>fingerprintOf('composition',{frame:st.frame,safe:st.safe,items:st.items.map(i=>({id:i.id,rect:i.rect,movable:i.movable})),dropped:st.dropped,
  entries:st.entries.map(e=>({name:e.name,spec:e.spec,enabled:e.enabled,strength:e.strength})),allowOverlap:st.allowOverlap,ignore:st.ignore});

 const solve=st=>{
  const items=st.items.filter(i=>!st.dropped.includes(i.id));
  const requested={},movable=items.filter(i=>i.movable!==false);
  const violations=[];
  for(const i of movable){
   requested[i.id]={requested:{width:i.rect.width,height:i.rect.height},available:{width:st.safe.width,height:st.safe.height}};
   if(i.rect.width>st.safe.width+eps)violations.push({kind:'size-exceeds-safe',ids:[i.id],axis:'width',requested:i.rect.width,available:st.safe.width});
   if(i.rect.height>st.safe.height+eps)violations.push({kind:'size-exceeds-safe',ids:[i.id],axis:'height',requested:i.rect.height,available:st.safe.height});
  }
  const states=Object.fromEntries(st.entries.map(e=>[e.name,e.enabled?'pending':'disabled']));
  for(const e of st.entries)if(e.enabled&&e.ids.some(id=>st.dropped.includes(id)))states[e.name]='skipped';
  const base={dimensions:requested,entries:st.entries.map(e=>e.name)};
  const out=extra=>({...base,...extra,entries:st.entries.map(e=>({name:e.name,role:e.role,state:states[e.name]}))});
  if(violations.length){
   for(const e of st.entries)if(states[e.name]==='pending')states[e.name]='unreachable';
   return out({ok:false,outcome:'rejected',reason:'infeasible',category:'conflict',message:`${violations[0].ids[0]} is larger than the safe area (${violations[0].axis}: ${violations[0].requested} > ${violations[0].available})`,violations,limiting:[],conflict:null});
  }
  let scene;
  try{scene=createScene({frame:st.frame,safe:st.safe,space:st.space,items});}
  catch(error){const f=caught(error);return out({...f,violations:[],limiting:[],conflict:null});}
  for(const e of st.entries){
   if(states[e.name]!=='pending')continue;
   let groups;
   try{groups=buildOf(e)(scene);}catch(error){states[e.name]='invalid';const f=caught(error);return out({...f,violations:[],limiting:[e.name],conflict:null});}
   const r=scene.add(groups);
   if(!r.ok){
    states[e.name]='blocked';
    const names=(r.conflict?.rules??[]).map(x=>x.name??String(x.id));
    const limiting=[...new Set(names.filter(n=>n in states))];
    for(const n of limiting)if(states[n]==='pending'||states[n]==='applied')states[n]='limiting';
    const sizes=names.filter(n=>n.startsWith('size:'));
    return out({ok:false,outcome:'rejected',reason:r.reason,category:r.category,message:r.message,violations:[],limiting:limiting.length?limiting:[e.name],blockedBy:e.name,conflict:r.conflict??null,...(sizes.length?{sizeRules:sizes}:{})});
   }
   states[e.name]='applied';
  }
  const rects=scene.rects,moving=Object.keys(rects);
  const check=checkPlacements({frame:st.frame,safe:st.safe,items,allowOverlap:st.allowOverlap},rects);
  const after=[],ignored=[];
  const muted=v=>st.ignore.some(g=>(g.kind===undefined||g.kind===v.reason||g.kind===v.kind)&&(!g.ids||v.ids.every(id=>g.ids.includes(id))));
  for(const v of check.violations)(muted(v)?ignored:after).push({kind:v.reason,ids:v.ids});
  const proposed=Object.fromEntries(moving.map(id=>{const m=items.find(i=>i.id===id).rect;return [id,{dx:rects[id].x-m.x,dy:rects[id].y-m.y}];}));
  return out({ok:true,outcome:after.length?'violations':'satisfied',rects,scene,violations:after,ignored,allowedOverlaps:check.allowedOverlaps.map(v=>({kind:v.reason,ids:v.ids})),limiting:[],proposed,conflict:null});
 };
 const strip=r=>{
  const {scene,...rest}=r;
  if(scene)Object.defineProperty(rest,'internals',{value:{snapshot:scene.layout.snapshot,ids:scene.ids},enumerable:false});
  return rest;
 };
 const unsupported=Object.freeze(['contrast','hidden-ink','arbitrary-occlusion']);
 const inspectState=st=>{
  const r=strip(solve(st)),out={...r,revision:st.revision,unsupported:[...unsupported]};
  if(r.internals)Object.defineProperty(out,'internals',{value:r.internals,enumerable:false});
  return out;
 };
 const explainText=r=>{
  if(r.ok&&!r.violations.length)return ['Every entry holds and no violation remains.'];
  const lines=[];
  for(const v of r.violations)lines.push(v.kind==='size-exceeds-safe'?`${v.ids[0]} needs ${v.requested} of ${v.axis} but only ${v.available} is available.`:`${v.kind}: ${v.ids.join(' and ')}.`);
  if(!r.ok&&r.limiting?.length)lines.push(`These entries cannot hold together: ${r.limiting.join(', ')}.`);
  if(!r.ok&&!lines.length)lines.push(r.message);
  return lines;
 };
 const apply=(st,ops)=>{
  const next={...st,revision:fresh(),items:st.items.map(i=>({...i})),entries:st.entries.map(e=>({...e})),dropped:[...st.dropped],safe:copy(st.safe)};
  for(const op of ops){
   if(op.op==='remove-entry')next.entries=next.entries.filter(e=>e.name!==op.name);
   else if(op.op==='replace-entry')next.entries=next.entries.map(e=>e.name===op.name?{...e,spec:op.spec,ids:idsOfSpec(op.spec,e.ids)}:e);
   else if(op.op==='add-entry')next.entries.push(op.entry);
   else if(op.op==='set-safe'){next.safe=copy(op.safe);next.safeName=op.name;}
   else if(op.op==='set-item')next.items=next.items.map(i=>i.id===op.id?{...i,rect:copy(op.rect)}:i);
   else if(op.op==='drop-item')next.dropped.push(op.id);
  }
  return next;
 };
 const describe=ops=>ops.map(op=>op.op==='add-entry'?{op:'add-entry',name:op.entry.name,spec:portable(op.entry.spec)?clone(op.entry.spec):'<function>'}
  :op.op==='replace-entry'?{op:op.op,name:op.name,spec:portable(op.spec)?clone(op.spec):'<function>'}:clone(op));
 const measured=(st,id)=>st.items.find(i=>i.id===id).rect;
 const moved=(r,st)=>r.ok?Object.entries(r.proposed).filter(([,d])=>Math.abs(d.dx)>eps||Math.abs(d.dy)>eps).map(([id,d])=>({id,...d})):[];

 const api={
  get revision(){return state.revision;},
  get entries(){return state.entries.map(e=>({name:e.name,role:e.role,enabled:e.enabled,locked:e.locked,ids:[...e.ids],portable:portable(e.spec)}));},
  /** The last composition that solved with no remaining violation. */
  get accepted(){return accepted?{revision:accepted.revision,rects:clone(accepted.rects)}:null;},
  /** Add or replace a named entry. Nothing is solved: an infeasible composition is still valid data. */
  define(name,spec,options){
   try{
    const entry=normalizeEntry(name,spec,options);
    const next={...state,revision:fresh(),entries:state.entries.some(e=>e.name===name)?state.entries.map(e=>e.name===name?entry:e):[...state.entries,entry]};
    history.push(state);state=next;return {ok:true,outcome:'applied',revision:state.revision};
   }catch(error){return caught(error);}
  },
  setEnabled(name,enabled){
   if(!state.entries.some(e=>e.name===name))return failure('unknown-rule',`Unknown entry ${name}`,{name});
   history.push(state);state={...state,revision:fresh(),entries:state.entries.map(e=>e.name===name?{...e,enabled:!!enabled}:e)};
   return {ok:true,outcome:'applied',revision:state.revision};
  },
  /** Replace measurements (for example after re-measuring). Any suggestion made before is stale afterwards. */
  remeasure(updates){
   try{
    const next=state.items.map(i=>({...i}));
    for(const u of updates){
     const i=next.find(x=>x.id===u.id);if(!i)bad('unknown-target',`Unknown item ${u.id}`,{ids:[u.id]});
     if(!isRect(u.rect))bad('invalid-input',`${u.id} needs a rectangle`,{ids:[u.id]});
     i.rect=copy(u.rect);
    }
    history.push(state);state={...state,revision:fresh(),items:next};return {ok:true,outcome:'applied',revision:state.revision};
   }catch(error){return caught(error);}
  },
  /** Allow a pair to overlap on purpose (an authored exception; `'*'` matches any id). It never depends on the solver. */
  allowOverlap(a,b){
   if(typeof a!=='string'||typeof b!=='string'||!a||!b)return failure('invalid-input','allowOverlap needs two item ids (or "*" for any)');
   for(const id of [a,b])if(id!=='*'&&!state.items.some(i=>i.id===id))return failure('unknown-target',`Unknown item ${id}`,{ids:[id]});
   history.push(state);state={...state,revision:fresh(),allowOverlap:[...state.allowOverlap,[a,b]]};return {ok:true,outcome:'applied',revision:state.revision};},
  /** Mute a kind of violation for some ids (`{ kind, ids }`). Muted violations are listed under `ignored`, never removed from the report. */
  ignore(scope){
   if(!scope||typeof scope!=='object')return failure('invalid-input','ignore needs { kind?, ids? }');
   history.push(state);state={...state,revision:fresh(),ignore:[...state.ignore,{...scope}]};return {ok:true,outcome:'applied',revision:state.revision};
  },
  unignore(scope){
   const next=state.ignore.filter(g=>JSON.stringify(g)!==JSON.stringify(scope));
   if(next.length===state.ignore.length)return failure('unknown-rule','That ignore scope is not set');
   history.push(state);state={...state,revision:fresh(),ignore:next};return {ok:true,outcome:'applied',revision:state.revision};
  },
  /** Solve and report: what holds, what limits it, requested and available sizes, proposed adjustments and remaining violations. */
  inspect(){const r=inspectState(state);if(r.ok&&!r.violations.length)accepted={revision:state.revision,rects:clone(r.rects)};return r;},
  /** `inspect` plus plain sentences. */
  explain(){const r=api.inspect();return {...r,lines:explainText(r)};},
  /** The entries that mention an item, by id or by an object with an `id`, with whether each holds right now. */
  rulesFor(target){
   const id=typeof target==='string'?target:target?.id;
   if(typeof id!=='string')return failure('invalid-input','rulesFor needs an id or an object with an id');
   if(!state.items.some(i=>i.id===id))return failure('unknown-target',`Unknown item ${id}`,{ids:[id]});
   const r=inspectState(state),by=Object.fromEntries(r.entries.map(e=>[e.name,e.state]));
   return {ok:true,id,rules:state.entries.filter(e=>e.ids.includes(id)).map(e=>({name:e.name,role:e.role,enabled:e.enabled,state:by[e.name],limiting:r.limiting.includes(e.name)}))};
  },
  /** Rank repairs. Each is previewed on a copy (nothing changes) and described as data (`ops`). Never applied here.
   * Order: resolves the problem first, then translation, relaxing a rule, widening the safe area, a fallback measurement, dropping a label; ties by displacement and name. */
  suggest({limit=8,maxSolves=64,includeUnresolved=false}={}){
   const current=inspectState(state),base=state.revision;
   if(current.ok&&!current.violations.length)return {ok:true,clean:true,base,current,candidates:[],budget:{solves:0,stopped:false}};
   candidates.clear();
   const found=[];let solves=0,stopped=false;
   const consider=(kind,label,ops,extra={})=>{
    if(solves>=maxSolves){stopped=true;return;}
    const id=`${kind}:${extra.target??label}`;
    if(rejected.has(id)||found.some(c=>c.id===id))return;
    const blocked=extra.needs&&!policy.approve.includes(extra.needs)?'not-approved':undefined;
    const cand={id,kind,label,cost:extra.cost??COST[kind],base,reversible:true,...(extra.needs?{requires:extra.needs}:{}),ops:describe(ops),available:!blocked,...(blocked?{blocked}:{})};
    if(!blocked){
     solves++;
     const next=apply(state,ops),r=inspectState(next);
     cand.preview={ok:r.ok,rects:r.ok?r.rects:undefined,moved:moved(r,next),violations:r.violations,...(r.ok?{}:{reason:r.reason,limiting:r.limiting})};
     cand.changes=changesOf(current,r);
     cand.resolves=r.ok&&!r.violations.length;
     cand.improves=r.ok&&(!current.ok||r.violations.length<current.violations.length);
     cand.displacement=r.ok?moved(r,next).reduce((n,m)=>n+Math.abs(m.dx)+Math.abs(m.dy),0):Infinity;
     if(!cand.resolves&&!(includeUnresolved&&cand.improves))return;
    }else{cand.resolves=false;cand.displacement=Infinity;}
    candidates.set(id,{ops,key:key(apply(state,ops)),base,blocked,requires:extra.needs});
    found.push(cand);
   };
   // translation: keep every rule, move items as little as collisions require
   if(current.ok||current.reason!=='infeasible'){
    const movable=state.items.filter(i=>!state.dropped.includes(i.id));
    if(solves<maxSolves){
     solves++;
     const entries=state.entries.filter(e=>e.enabled&&!e.ids.some(id=>state.dropped.includes(id)));
     const placed=placeAround({frame:state.frame,safe:state.safe,space:state.space,items:movable,allowOverlap:state.allowOverlap,rules:s=>entries.map(e=>buildOf(e)(s)),limits:{nodes:400}});
     if(placed.ok){
      const ops=Object.entries(placed.rects).filter(([id,r])=>{const m=measured(state,id);return Math.abs(r.x-m.x)>eps||Math.abs(r.y-m.y)>eps;}).map(([id,r])=>({op:'add-entry',entry:normalizeEntry(`repair:translate:${id}`,{kind:'pin',id,at:{x:r.x,y:r.y}},{role:'pin'})}));
      if(ops.length){solves--;consider('translate','Move items apart, keeping every rule',ops,{target:'all'});}
     }
    }
   }
   // relaxations of the limiting entries
   if(!current.ok){
    for(const name of current.limiting){
     const e=state.entries.find(x=>x.name===name);if(!e||e.locked)continue;
     for(const r of e.relax)consider('relax',r.label,[r.spec?{op:'replace-entry',name,spec:r.spec}:{op:'remove-entry',name}],{cost:r.cost,target:`${name}/${r.id}`});
     if(typeof e.spec!=='function'&&e.spec.kind==='pin'){
      const keys=Object.keys(e.spec.at);
      if(keys.length>1)for(const k of keys){const at={...e.spec.at};delete at[k];consider('release-axis',`Release ${k} of ${name}`,[{op:'replace-entry',name,spec:{...e.spec,at}}],{target:`${name}/${k}`});}
      consider('unpin',`Release ${name}`,[{op:'remove-entry',name}],{target:name});
     }else if(typeof e.spec!=='function'&&RELATIVE[e.spec.kind]){
      if((e.spec.gap??0)>e.minGap+eps)consider('shrink-gap',`Shrink the gap of ${name} to ${e.minGap}`,[{op:'replace-entry',name,spec:{...e.spec,gap:e.minGap}}],{target:name});
      consider('relax',`Drop ${name}`,[{op:'remove-entry',name}],{cost:COST.unpin,target:`${name}/drop`});
     }
    }
   }
   // a wider safe area
   for(const w of policy.widen)if(w.safe.width>state.safe.width+eps||w.safe.height>state.safe.height+eps)consider('widen',`Use the ${w.name} safe area`,[{op:'set-safe',name:w.name,safe:w.safe}],{target:w.name});
   // approved fallbacks: a wrapped or variant measurement (reflow itself stays with ecmanim)
   for(const w of policy.wrap)if(state.items.some(i=>i.id===w.id))consider(w.policy==='variant'?'variant':'wrap',`Use the ${w.name} form of ${w.id}`,[{op:'set-item',id:w.id,rect:w.rect}],{needs:w.policy==='variant'?undefined:'reflow',target:`${w.id}/${w.name}`});
   // dropping a label
   for(const id of policy.drop)if(state.items.some(i=>i.id===id)&&!state.dropped.includes(id)&&state.items.filter(i=>i.movable!==false&&!state.dropped.includes(i.id)).length>1)consider('drop',`Drop ${id}`,[{op:'drop-item',id}],{target:id});
   found.sort((a,b)=>(b.resolves-a.resolves)||(a.cost-b.cost)||(a.displacement-b.displacement)||(a.id<b.id?-1:1));
   found.forEach((c,i)=>{c.rank=i+1;});
   return {ok:true,clean:false,base,current,candidates:found.slice(0,limit).map(c=>Object.freeze(c)),budget:{solves,stopped},
    ...(found.length?{}:{note:'No repair in the declared policy resolves this. Contrast, hidden ink and arbitrary occlusion are not repaired automatically.'})};
  },
  /** Apply one suggested repair. A candidate made for an older state is stale and nothing changes; so is one that would return to a state already visited. */
  accept(candidate){
   // only what this composition recorded when it suggested the repair counts: a copy or a doctored candidate carries no authority
   const stored=candidates.get(candidate?.id);
   if(!stored)return failure('unknown-candidate','That candidate was not suggested by this composition');
   if(stored.base!==state.revision)return failure('stale-candidate','The composition changed after this repair was suggested; suggest again',{base:stored.base,revision:state.revision});
   if(stored.blocked)return failure('not-approved',`This repair needs approval for ${stored.requires}`,{requires:stored.requires});
   if(visited.has(stored.key))return failure('repeated-state','This repair returns to a composition that was already tried',{id:candidate.id});
   const before=state,next=apply(before,stored.ops),r=inspectState(next),prior=inspectState(before);
   if(!r.ok||r.violations.length)return failure('plan-rejected','The repair no longer resolves the composition after re-inspection',{inspection:r});
   visited.add(key(before));history.push(before);state=next;visited.add(stored.key);
   accepted={revision:next.revision,rects:clone(r.rects)};candidates.clear();
   return {ok:true,outcome:'applied',inspection:r,changes:changesOf(prior,r),revision:next.revision,restorable:history.length};
  },
  /** Remember that a repair was declined: it is not suggested again. */
  reject(candidate){if(!candidate?.id)return failure('invalid-input','reject needs a candidate');rejected.add(candidate.id);return {ok:true,outcome:'applied'};},
  /** Go back one accepted or authored step. Repairs are reversible: the previous state returns exactly. */
  restore(){
   if(!history.length)return failure('unknown-target','Nothing to restore');
   visited.delete(key(state));state=history.pop();candidates.clear();
   return {ok:true,outcome:'applied',revision:state.revision,inspection:api.inspect()};
  },
  /** The authored data. Entries built from functions are named but not portable; everything else loads back with `createComposition`. */
  toJSON(){
   return clone({version:1,frame:state.frame,safe:state.safe,space:state.space,items:state.items,dropped:state.dropped,allowOverlap:state.allowOverlap,ignore:state.ignore,
    entries:state.entries.map(e=>({name:e.name,role:e.role,enabled:e.enabled,locked:e.locked,minGap:e.minGap,strength:e.strength,...(portable(e.spec)?{spec:e.spec}:{portable:false}),ids:e.ids,
     relax:e.relax.filter(r=>r.spec===null||portable(r.spec))})),
    repairs:{widen:policy.widen,wrap:policy.wrap,drop:policy.drop,approve:policy.approve}});
  }
 };
 void counter;
 return api;
};
