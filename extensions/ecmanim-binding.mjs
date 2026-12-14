// Disposable scene bindings (constrain#36).
//
// A binding keeps relationships true while a scene animates. It is a placement solver in the shape ecmanim's placement hook takes
// (`attachPlacementHook(scene, { solver })`), plus a lifecycle: named rules you can enable, disable, replace and drive, pins, holding a pose,
// releasing control, observation, simulated edits, snapshots and idempotent disposal. Nothing here imports ecmanim.
//
// Policy when an animation and a rule want the same property: the binding writes ABSOLUTE geometry after animation (that is where the hook runs),
// so the rule wins every frame it is active. To let an animation win, `yield` the object: it becomes an obstacle (read, never moved) until you `reclaim` it.
// Pausing or releasing control returns the objects unchanged; holding returns the last accepted pose.
import {createScene,failure,caught,categoryOf,fingerprintOf} from './ecmanim-scene.mjs';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
const EPS=1e-6;
const CACHE=32;
const sameRect=(a,b)=>Math.abs(a.x-b.x)<=EPS&&Math.abs(a.y-b.y)<=EPS&&Math.abs(a.width-b.width)<=EPS&&Math.abs(a.height-b.height)<=EPS;
const defn=v=>typeof v==='number'?v:typeof v==='function'?`fn:${Function.prototype.toString.call(v)}`:typeof v?.toJSON==='function'?v.toJSON():typeof v?.value==='function'?`fn:${Function.prototype.toString.call(v.value)}`:null;

/** Create a disposable binding.
 * Options: `rules` (`{ name: (scene, ctx) => RuleGroup }`, or `{ build, enabled }`), `pins` (`{ id: PinAt }`), `parameters` (`{ name: number | (t) => number | { value(t) } }`),
 * `clock` (`() => time`), `timeIndependent` (default false: the logical time is part of the cache key, so a rule or `solve` that reads `ctx.time` is never served a result from another time; set it to true only when every rule depends on the measurements and the parameters alone, to skip re-solving a static pose at many times), `mode` (`'strict'` returns a failure; `'last-valid'` keeps the last accepted pose), `solve` (replace the rule solve with
 * `(problem, ctx) => proposal`, for example any `createLabelSolver()` result), `fingerprint` (a string covering values your functions close over).
 * `ctx` is `{ time, params, driver(ruleName), movable(id) }`; return no rules for an object that is not movable (yielded or fixed).
 * @example const binding=createBinding({rules:{follow:(s,ctx)=>equal(s.ref(ctx.driver('follow')).left,s.fixed('Anchor').right+ctx.params.gap,{name:'follow'})},drivers:{follow:'Label'},parameters:{gap:.2}});
 */
export const createBinding=(options={})=>{
 const {mode:initialMode='strict',clock,solve:custom,fingerprint:userFingerprint,timeIndependent=false}=options;
 if(!['strict','last-valid'].includes(initialMode))bad('invalid-input','mode accepts strict or last-valid');
 let disposed=false,revision=0,paused=false,held=false,mode=initialMode,evaluating=false,inTransaction=false;
 let rules=new Map(),pins=new Map(),drivers=new Map(Object.entries(options.drivers??{})),yielded=new Set(),parameters=new Map(Object.entries(options.parameters??{}));
 let observers=new Set(),cache=new Map(),lastValid=null,lastProblem=null,lastKey=null,lastTime=null,lastRects=null,lastResult=null,hook=null,lastInputs=null;
 const stats={evaluations:0,solves:0,skipped:0,degraded:0,released:0,held:0,lastInvalidation:[]};
 const addRule=(name,spec)=>{
  if(typeof name!=='string'||!name||name.length>96)bad('invalid-input','A rule needs a name of at most 96 characters');
  const build=typeof spec==='function'?spec:spec?.build;
  if(typeof build!=='function')bad('invalid-input',`Rule ${name} needs a build function`);
  rules.set(name,{build,enabled:spec?.enabled!==false});
 };
 for(const [name,spec] of Object.entries(options.rules??{}))addRule(name,spec);
 for(const [id,at] of Object.entries(options.pins??{}))pins.set(id,{...at});

 const live=()=>{if(disposed)bad('detached','This binding was disposed');};
 const stateOf=()=>({rules:new Map([...rules].map(([k,v])=>[k,{...v}])),pins:new Map([...pins].map(([k,v])=>[k,{...v}])),drivers:new Map(drivers),yielded:new Set(yielded),
  parameters:new Map(parameters),paused,held,mode,revision,lastValid:lastValid&&clone(lastValid)});
 const putState=s=>{rules=s.rules;pins=s.pins;drivers=s.drivers;yielded=s.yielded;parameters=s.parameters;paused=s.paused;held=s.held;mode=s.mode;revision=s.revision;lastValid=s.lastValid;cache.clear();};
 const touch=()=>{revision++;cache.clear();};

 // ecmanim stamps each problem with the logical time and frame index. The frame index and the stamp's own time stay out of the key, but the logical time `ctx.time` is
 // in it unless `timeIndependent`: a rule may read it, and a result must never be reused at another time.
 const stampKey=stamp=>stamp&&typeof stamp==='object'?Object.fromEntries(Object.entries(stamp).filter(([k])=>!['time','frameIndex','frame'].includes(k))):stamp??null;
 const timeNow=(time,problem)=>time!==undefined?time:typeof clock==='function'?clock():finite(problem?.stamp?.time)?problem.stamp.time:0;
 const paramsAt=t=>{
  const out={};
  for(const [name,p] of parameters){
   const v=typeof p==='number'?p:typeof p==='function'?p(t):p?.value?.(t);
   if(!finite(v))bad('invalid-input',`Parameter ${name} is not a finite number at time ${t}`,{name,time:t});
   out[name]=v;
  }
  return out;
 };
 const keyOf=(problem,time,params)=>JSON.stringify({r:revision,m:mode,T:timeIndependent?null:time,t:stampKey(problem.stamp),s:problem.space??null,f:problem.frame,a:problem.safe??null,p:params,
  i:problem.items.map(i=>[i.id,i.movable!==false&&!yielded.has(i.id),i.parent??null,i.rect.x,i.rect.y,i.rect.width,i.rect.height])});
 const reasonsFor=problem=>{
  const prev=lastInputs,now={stamp:JSON.stringify(stampKey(problem.stamp)),camera:JSON.stringify([problem.space??null,problem.frame,problem.safe??null]),ids:problem.items.map(i=>i.id).join('\u0000'),
   rects:JSON.stringify(problem.items.map(i=>i.rect)),revision};
  const out=[];
  if(prev){
   if(prev.stamp!==now.stamp)out.push('stamp');
   if(prev.camera!==now.camera)out.push('frame');
   if(prev.ids!==now.ids)out.push('membership');
   if(prev.rects!==now.rects)out.push('geometry');
   if(prev.revision!==now.revision)out.push('rules');
  }
  lastInputs=now;
  return out;
 };

 const solveRules=(problem,ctx)=>{
  const movableItems=problem.items.filter(i=>i.movable!==false&&!yielded.has(i.id));
  const movableIds=new Set(movableItems.map(i=>i.id));
  const byId=new Map(problem.items.map(i=>[i.id,i]));
  // a descendant of a movable item is carried by it; placing both would write it twice
  const carried=[],targets=movableItems.filter(i=>{
   for(let p=byId.get(i.id)?.parent;p;p=byId.get(p)?.parent)if(movableIds.has(p)){carried.push(i.id);return false;}
   return true;
  });
  if(!targets.length)return {ok:true,placements:[],carried};
  const items=problem.items.filter(i=>!carried.includes(i.id)).map(i=>({id:i.id,name:i.name,rect:i.rect,movable:i.movable!==false&&!yielded.has(i.id),...(i.parent?{parent:i.parent}:{})}));
  const scene=createScene({frame:problem.frame,safe:problem.safe??problem.frame,space:problem.space,items});
  for(const [name,r] of rules){
   if(!r.enabled)continue;
   const groups=r.build(scene,ctx);
   if(groups===undefined||groups===null||(Array.isArray(groups)&&!groups.length))continue;
   const added=scene.add(groups);
   if(!added.ok)return {...failure(added.reason,added.message,{...added.detail,rule:name}),...(added.conflict?{conflict:added.conflict}:{})};
  }
  for(const [id,at] of pins){
   if(!scene.ids.includes(id))continue;
   const r=scene.pin(id,at,{name:`pin:${id}`});
   if(!r.ok)return {...failure(r.reason,r.message,{...r.detail,pin:id}),...(r.conflict?{conflict:r.conflict}:{})};
  }
  const rects=scene.rects,asked=new Map(items.map(i=>[i.id,i.rect])),snap=(v,w)=>Math.abs(v-w)<=EPS?w:v;
  // Solver noise below the tolerance is not a move, and a size never changes.
  return {ok:true,placements:scene.ids.map(id=>{const r=rects[id],m=asked.get(id);return {id,rect:{x:snap(r.x,m.x),y:snap(r.y,m.y),width:m.width,height:m.height}};}),carried};
 };
 const identity=problem=>({ok:true,placements:problem.items.filter(i=>i.movable!==false).map(i=>({id:i.id,rect:copy(i.rect)}))});
 const fromLast=problem=>({ok:true,placements:problem.items.filter(i=>i.movable!==false).map(i=>({id:i.id,rect:lastValid?.[i.id]?copy(lastValid[i.id]):copy(i.rect)}))});
 const notify=(placements)=>{
  const now=Object.fromEntries(placements.map(p=>[p.id,p.rect])),before=lastRects;lastRects=now;
  if(!observers.size)return;
  for(const o of [...observers]){
   const changes=placements.filter(p=>o.match(p.id)&&(!before?.[p.id]||!sameRect(before[p.id],p.rect))).map(p=>({id:p.id,from:before?.[p.id]?copy(before[p.id]):null,to:copy(p.rect)}));
   if(changes.length)try{o.callback(changes);}catch(error){/* an observer cannot break the frame */void error;}
  }
 };

 // The pure part of a solve: the current rules, pins, drivers, yielded set and parameters over one problem at one time. It touches no cache, statistic, observer or pose.
 const compute=(problem,t,params)=>{
  const ctx={time:t,params,driver:name=>drivers.get(name),movable:id=>!yielded.has(id)&&problem.items.some(i=>i.id===id&&i.movable!==false)};
  let result;
  try{result=custom?custom(problem,ctx):solveRules(problem,ctx);}catch(error){result=caught(error);}
  if(!result?.ok)return result??failure('solver-threw','The solver returned nothing');
  return {ok:true,placements:result.placements.map(p=>({id:p.id,rect:copy(p.rect)})),...(result.carried?.length?{carried:result.carried}:{})};
 };
 const probe=(problem,{time}={})=>{
  if(disposed)return {...failure('detached','This binding was disposed'),detached:true};
  if(!problem||!Array.isArray(problem.items)||!problem.frame)return failure('invalid-input','A placement problem needs a frame and items');
  const t=timeNow(time,problem);
  let params;try{params=paramsAt(t);}catch(error){return caught(error);}
  return compute(problem,t,params);
 };

 const evaluate=(problem,{time}={})=>{
  if(disposed)return {...failure('detached','This binding was disposed'),detached:true};
  if(evaluating)return lastResult??failure('solver-threw','Re-entrant evaluation');
  evaluating=true;
  try{
   stats.evaluations++;
   if(!problem||!Array.isArray(problem.items)||!problem.frame)return failure('invalid-input','A placement problem needs a frame and items');
   const t=timeNow(time,problem);
   if(paused){stats.released++;return identity(problem);}
   if(held){stats.held++;return fromLast(problem);}
   let params;try{params=paramsAt(t);}catch(error){return caught(error);}
   const key=keyOf(problem,t,params);
   if(cache.has(key)){stats.skipped++;const hit=cache.get(key);cache.delete(key);cache.set(key,hit);lastTime=t;return hit;}
   stats.lastInvalidation=reasonsFor(problem);
   stats.solves++;
   const computed=compute(problem,t,params);
   if(!computed.ok){
    const failed=computed;
    if(mode==='last-valid'&&lastValid){stats.degraded++;lastResult={...fromLast(problem),degraded:true,cause:{reason:failed.reason,category:failed.category,message:failed.message}};return lastResult;}
    lastResult=failed;return failed;
   }
   const out=computed,placements=out.placements;
   lastValid={...(lastValid??{}),...Object.fromEntries(placements.map(p=>[p.id,copy(p.rect)]))};
   cache.set(key,out);if(cache.size>CACHE)cache.delete(cache.keys().next().value);
   lastProblem=problem;lastKey=key;lastTime=t;lastResult=out;
   notify(placements);
   return out;
  }finally{evaluating=false;}
 };

 const solver=problem=>{const r=evaluate(problem);return r.ok?{ok:true,placements:r.placements}:{ok:false,reason:r.reason,category:r.category,...(r.detail?{detail:r.detail}:{}),message:r.message};};
 Object.defineProperty(solver,'fingerprint',{enumerable:true,get:()=>typeof userFingerprint==='string'?userFingerprint:fingerprintOf('constrain-binding',{
  rules:[...rules].map(([k,v])=>[k,v.enabled,v.build]),pins:[...pins],drivers:[...drivers],yielded:[...yielded].sort(),mode,paused,held,
  parameters:[...parameters].map(([k,v])=>[k,defn(v)]),custom:custom??null,timeIndependent})});

 const edit=fn=>{live();fn();touch();return {ok:true,outcome:'applied',revision};};
 const guard=fn=>{try{return fn();}catch(error){return caught(error);}};
 const check=()=>{
  if(!lastProblem)return {ok:true,checked:false};
  const saved={cache:new Map(cache)};cache.clear();
  const wasPaused=paused,wasHeld=held;paused=false;held=false;
  const r=evaluate(lastProblem,{time:lastTime??undefined});
  paused=wasPaused;held=wasHeld;void saved;
  return r.ok?{ok:true,checked:true,placements:r.placements}:r;
 };
 const trial=(fn,keep)=>{
  live();
  if(typeof fn!=='function'||fn.constructor?.name==='AsyncFunction')bad('invalid-input','Use a synchronous callback: an async callback would edit the binding after the call returned');
  if(inTransaction)return failure('invalid-input','transaction and simulate do not nest');
  inTransaction=true;
  let open=true;
  // the callback gets a view that stops working when the call ends, so a deferred edit cannot reach the live binding
  const guarded=new Proxy(api,Object.fromEntries(['get','set','has','deleteProperty','defineProperty','ownKeys','getOwnPropertyDescriptor'].map(trap=>[trap,(target,...args)=>{
   if(!open)throw new TypeError('The binding passed to a simulate or transaction callback is no longer valid after the call returned; use it synchronously');
   return Reflect[trap](target,...args);
  }])));
  const before=stateOf(),beforeCache=new Map(cache),beforeStats={...stats},beforeLast=[lastProblem,lastKey,lastTime,lastRects,lastResult,lastInputs],obs=new Set(observers);
  try{
   observers=new Set();
   const returned=fn(guarded);
   if(returned&&typeof returned.then==='function')bad('invalid-input','Use a synchronous callback: an async callback would edit the binding after the call returned');
   revision++;cache.clear();
   const r=check();
   observers=obs;
   if(!r.ok||!keep){
    putState(before);cache=beforeCache;Object.assign(stats,beforeStats);[lastProblem,lastKey,lastTime,lastRects,lastResult,lastInputs]=beforeLast;
    return r.ok?{ok:true,outcome:'unchanged',simulated:true,placements:r.placements??[],checked:r.checked}:{...r,outcome:'rejected',rolledBack:true};
   }
   if(r.checked){lastRects=beforeLast[3];notify(r.placements);}
   return {ok:true,outcome:'applied',placements:r.placements??[],checked:r.checked,revision};
  }catch(error){
   observers=obs;putState(before);cache=beforeCache;Object.assign(stats,beforeStats);[lastProblem,lastKey,lastTime,lastRects,lastResult,lastInputs]=beforeLast;
   return {...caught(error),outcome:'rejected',rolledBack:true};
  }finally{inTransaction=false;open=false;}
 };

 const api={
  solver,
  get fingerprint(){return solver.fingerprint;},
  get disposed(){return disposed;},
  get paused(){return paused;},
  get held(){return held;},
  get mode(){return mode;},
  get revision(){return revision;},
  get lastResult(){return lastResult;},
  get stats(){return {...stats,lastInvalidation:[...stats.lastInvalidation],cache:cache.size};},
  /** What the binding still holds. Every count is zero after `dispose`. */
  get retained(){return {rules:rules.size,pins:pins.size,observers:observers.size,cache:cache.size,problem:lastProblem?1:0,hook:hook?1:0,parameters:parameters.size};},
  /** Evaluate one problem at one logical time. The same inputs at the same time give the same answer without solving again. */
  evaluate,
  /** Solve one problem at one logical time on a detached copy of the current rules: the constrained answer, even while paused or held, with no cache, statistic, observer,
   * pose or `lastResult` change. `bakeBinding` uses it, so baking never disturbs a live binding. */
  probe,
  /** Options to spread into ecmanim's `attachPlacementHook`: `{ solver, onResult }`. */
  hookOptions:()=>({solver,onResult:result=>{if(!disposed)lastResult={...lastResult,hook:{outcome:result?.outcome,ok:result?.ok,reason:result?.reason}};}}),
  /** Attach through the hook factory you already have: `binding.attach(attachPlacementHook, scene, { targets })`. One attachment at a time. */
  attach:(attachFn,scene,hookOptions={})=>guard(()=>{
   live();
   if(hook)return failure('invalid-input','This binding is already attached; detach it first');
   if(typeof attachFn!=='function')bad('invalid-input','attach needs the hook factory (attachPlacementHook)');
   const mine=api.hookOptions();
   hook=attachFn(scene,{...hookOptions,solver:mine.solver,onResult:r=>{mine.onResult(r);hookOptions.onResult?.(r);}});
   return {ok:true,outcome:'applied',hook};
  }),
  /** Remove the hook (idempotent). The binding keeps its state and can attach again. */
  detach:()=>{const h=hook;hook=null;if(h)try{h.detach();}catch(error){void error;}return {ok:true,outcome:h?'applied':'unchanged'};},
  /** Release control: the objects stay as the animation leaves them. `resume` takes control back. */
  pause:()=>{live();paused=true;hook?.pause?.();return {ok:true,outcome:'applied'};},
  resume:()=>{live();paused=false;hook?.resume?.();return {ok:true,outcome:'applied'};},
  /** Hold the last accepted pose every frame without solving. When attached it also calls the hook's `freeze()` (ecmanim restores the last accepted geometry in world space each frame, so a camera pan does not move it); without a hook the held pose comes from the solver only. `unhold` calls `unfreeze()`. */
  hold:()=>{live();held=true;hook?.freeze?.();return {ok:true,outcome:'applied',pose:lastValid?clone(lastValid):null};},
  unhold:()=>{live();held=false;hook?.unfreeze?.();return {ok:true,outcome:'applied'};},
  rule:(name,spec)=>guard(()=>{live();if(rules.has(name))bad('invalid-input',`Rule ${name} exists; use replaceRule`);addRule(name,spec);touch();return {ok:true,outcome:'applied',revision};}),
  replaceRule:(name,spec)=>guard(()=>{live();if(!rules.has(name))bad('unknown-rule',`Unknown rule ${name}`,{name});addRule(name,spec);touch();return {ok:true,outcome:'applied',revision};}),
  removeRule:name=>guard(()=>{live();if(!rules.delete(name))bad('unknown-rule',`Unknown rule ${name}`,{name});touch();return {ok:true,outcome:'applied',revision};}),
  enable:name=>guard(()=>{live();const r=rules.get(name);if(!r)bad('unknown-rule',`Unknown rule ${name}`,{name});r.enabled=true;touch();return {ok:true,outcome:'applied',revision};}),
  disable:name=>guard(()=>{live();const r=rules.get(name);if(!r)bad('unknown-rule',`Unknown rule ${name}`,{name});r.enabled=false;touch();return {ok:true,outcome:'applied',revision};}),
  rules:()=>[...rules].map(([name,r])=>({name,enabled:r.enabled,driver:drivers.get(name)??null})),
  /** Keep an object where you say (`{ x, y, left, right, top, bottom, centerX, centerY }`) until `unpin`. */
  pin:(id,at)=>guard(()=>edit(()=>{if(typeof id!=='string'||!at||typeof at!=='object'||!Object.keys(at).length)bad('invalid-input','pin needs an id and at least one edge');pins.set(id,{...at});})),
  unpin:id=>guard(()=>edit(()=>{if(!pins.delete(id))bad('unknown-target',`${id} is not pinned`,{ids:[id]});})),
  /** Change which object drives a rule (rules read it with `ctx.driver(name)`). */
  drive:(rule,id)=>guard(()=>edit(()=>{if(!rules.has(rule))bad('unknown-rule',`Unknown rule ${rule}`,{name:rule});if(typeof id!=='string')bad('invalid-input','drive needs an object id');drivers.set(rule,id);})),
  /** Let the animation win for these objects: they become obstacles until `reclaim`. */
  yield:ids=>guard(()=>edit(()=>{for(const id of [].concat(ids))yielded.add(id);})),
  reclaim:ids=>guard(()=>edit(()=>{for(const id of [].concat(ids))yielded.delete(id);})),
  setParameter:(name,value)=>guard(()=>edit(()=>{parameters.set(name,value);})),
  setMode:next=>guard(()=>edit(()=>{if(!['strict','last-valid'].includes(next))bad('invalid-input','mode accepts strict or last-valid');mode=next;})),
  /** Forget what was measured (a font, camera or scene change you know about). The next frame solves again. */
  invalidate:()=>{live();touch();lastInputs=null;return {ok:true,outcome:'applied',revision};},
  /** Be told when the placements of the selected objects change. `select` is an id, a list of ids or a predicate. Dispose the returned watcher to stop. */
  observe:(select,callback)=>{
   live();
   if(typeof callback!=='function')bad('invalid-input','observe needs a callback');
   const match=typeof select==='function'?select:Array.isArray(select)?id=>select.includes(id):id=>id===select;
   const o={match,callback};observers.add(o);
   const watcher={get closed(){return !observers.has(o);},dispose(){observers.delete(o);},[Symbol.dispose](){observers.delete(o);}};
   return watcher;
  },
  /** Apply edits, then check them against the last problem: kept if it still solves, otherwise everything is restored. */
  transaction:fn=>guard(()=>trial(fn,true)),
  /** The same check as `transaction`, but nothing is kept. */
  simulate:fn=>guard(()=>trial(fn,false)),
  /** The state a binding can restore: rule names and flags, pins, drivers, yielded ids, mode, the last pose. Builders are code and are not stored. */
  snapshot:()=>{live();return {kind:'constrain.binding',version:1,rules:[...rules].map(([name,r])=>({name,enabled:r.enabled})),pins:Object.fromEntries([...pins].map(([k,v])=>[k,{...v}])),
   drivers:Object.fromEntries(drivers),yielded:[...yielded].sort(),mode,paused,held,pose:lastValid?clone(lastValid):null};},
  restore:snap=>guard(()=>{
   live();
   if(!snap||typeof snap!=='object'||snap.kind!=='constrain.binding'||!Array.isArray(snap.rules))return failure('malformed','Not a binding snapshot',{path:'snapshot'});
   if(!Number.isInteger(snap.version)||snap.version<1)return failure('unsupported-version','Unsupported binding snapshot version',{version:snap.version});
   if(snap.version>1)return failure('future-version','This snapshot was saved by a newer release',{version:snap.version});
   const missing=snap.rules.filter(r=>!rules.has(r.name)).map(r=>r.name);
   if(missing.length)return failure('unknown-rule','The snapshot names rules this binding does not have; register their builders first',{names:missing});
   const before=stateOf();
   try{
    for(const r of snap.rules)rules.get(r.name).enabled=r.enabled!==false;
    pins=new Map(Object.entries(snap.pins??{}).map(([k,v])=>[k,{...v}]));drivers=new Map(Object.entries(snap.drivers??{}));yielded=new Set(snap.yielded??[]);
    if(!['strict','last-valid'].includes(snap.mode))bad('malformed','mode is not valid',{path:'snapshot.mode'});
    mode=snap.mode;paused=!!snap.paused;held=!!snap.held;lastValid=snap.pose?clone(snap.pose):null;touch();
    return {ok:true,outcome:'applied',revision};
   }catch(error){putState(before);return caught(error);}
  }),
  /** Remove every callback, rule and cached measurement. Idempotent. `using` calls it too. */
  dispose:()=>{
   if(disposed)return;
   disposed=true;const h=hook;hook=null;if(h)try{h.detach?.();}catch(error){void error;}rules=new Map();pins=new Map();drivers=new Map();yielded=new Set();parameters=new Map();observers=new Set();cache=new Map();
   lastValid=null;lastProblem=null;lastKey=null;lastRects=null;lastResult=null;lastInputs=null;
  },
  [Symbol.dispose](){api.dispose();}
 };
 return api;
};
