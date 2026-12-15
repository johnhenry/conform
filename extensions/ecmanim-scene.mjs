// Measured 2D scenes on top of the affine layout (constrain#30, #31).
//
// ecmanim measures in a Y-up space where a rectangle's (x, y) is its minimum
// (bottom-left) corner. The affine layout works in the `container` space:
// origin at the top-left of the container, y down. A scene converts explicitly
// in both directions, pins every measured size with required rules, solves, and
// returns accepted geometry before anything is applied. Nothing imports ecmanim.
import {createLayout,equal,atLeast,atMost,share,distribute} from '../model/index.mjs';
import {resolveAnchor,rectOf,readAnchors} from './ecmanim-anchors.mjs';

export const EPSILON=1e-6;
export const MAX_ITEMS=16;
export const DEFAULT_SPACE=Object.freeze({name:'camera',units:'scene',origin:'center',yAxis:'up'});
export const CATEGORY={'invalid-input':'invalid','space-mismatch':'invalid','degenerate-size':'invalid','nested-targets':'invalid','duplicate-id':'conflict','unsupported-geometry':'invalid','size-changed':'invalid',
 'unknown-target':'missing','anchor-unavailable':'missing','stale-measurement':'missing','metric-unavailable':'missing','unknown-anchor':'missing','foreign-reference':'missing','unknown-rule':'missing','stale-candidate':'missing','stale-bake':'missing','detached':'missing','unknown-candidate':'missing','no-bake':'missing',
 'infeasible':'conflict','repeated-state':'conflict','no-match':'conflict','inverse-impossible':'conflict','not-approved':'conflict','limit-exceeded':'conflict','budget-exhausted':'conflict','plan-rejected':'conflict','domain':'conflict',
 'apply-failed':'failed','solver-threw':'failed','unresolved':'failed','cancelled':'failed','bake-failed':'failed','malformed':'invalid','unsupported-version':'invalid','future-version':'invalid','unknown-kind':'invalid'};
export const categoryOf=reason=>CATEGORY[reason]??'conflict';
/** A stable identity for a solver and its options, for ecmanim's cache key: sorted-key JSON with every function
 * replaced by its source text. A function's source does not see values it closed over; pass an explicit `fingerprint` to cover those. */
export const fingerprintOf=(prefix,options)=>{
 const norm=v=>typeof v==='function'?`fn:${Function.prototype.toString.call(v)}`:Array.isArray(v)?v.map(norm):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,norm(v[k])])):v;
 return prefix+':'+JSON.stringify(norm(options));
};
/** A rejected result in the shared contract. */
export const failure=(reason,message,detail,extra)=>({ok:false,outcome:'rejected',reason,category:categoryOf(reason),message,...(detail===undefined?{}:{detail}),...extra});
const raise=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
/** Turn a thrown adapter error into a rejected result. Unknown errors become `solver-threw`. */
export const caught=error=>error?.reason?failure(error.reason,error.message,error.detail):failure(error?.problem??'solver-threw',String(error?.message??error));

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const isRect=r=>r&&typeof r==='object'&&['x','y','width','height'].every(k=>finite(r[k]));
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const freeze=value=>{if(value&&typeof value==='object'){Object.freeze(value);for(const v of Object.values(value))freeze(v);}return value;};
const near=(a,b,e=EPSILON)=>Math.abs(a-b)<=e;
export const sameRect=(a,b,e=EPSILON)=>near(a.x,b.x,e)&&near(a.y,b.y,e)&&near(a.width,b.width,e)&&near(a.height,b.height,e);

/** Convert a Y-up rectangle (minimum corner) to the top-left, Y-down container space of `frame`.
 * `frame` is the Y-up rectangle whose top-left corner becomes (0, 0). */
export const toContainerRect=(rect,frame)=>{
 if(!isRect(rect)||!isRect(frame))raise('invalid-input','toContainerRect needs finite rectangles');
 return {x:rect.x-frame.x,y:frame.y+frame.height-(rect.y+rect.height),width:rect.width,height:rect.height};
};
/** Inverse of {@link toContainerRect}. */
export const fromContainerRect=(rect,frame)=>{
 if(!isRect(rect)||!isRect(frame))raise('invalid-input','fromContainerRect needs finite rectangles');
 return {x:rect.x+frame.x,y:frame.y+frame.height-(rect.y+rect.height),width:rect.width,height:rect.height};
};

const sameSpace=(a,b)=>a&&b&&['name','units','origin','yAxis'].every(k=>a[k]===b[k]);
const PASS=['z','rotation','scale','name'];
const normalize=(raw,space,seen)=>{
 if(!raw||typeof raw!=='object')raise('invalid-input','A measurement must be an object');
 const id=raw.id;
 if(typeof id!=='string'||!id.length||id.length>96)raise('invalid-input','Each measurement needs a string id of at most 96 characters');
 if(seen.has(id))raise('duplicate-id',`Duplicate id ${id}`,{ids:[id]});
 const anchors=readAnchors(raw.anchors);
 if(anchors.error)raise('invalid-input',`${id}: ${anchors.error}`,{ids:[id],...(anchors.anchor?{anchor:anchors.anchor}:{})});
 // Every part of a measurement carries its own stamp: the rectangle, the text metrics and the anchor report must all be in the scene's space.
 for(const [part,stamp] of [['measurement',raw.space??raw.stamp?.space],['text metrics',raw.text?.stamp?.space],['anchors',anchors.space]]){
  if(stamp&&!sameSpace(stamp,space))raise('space-mismatch',`${id}: the ${part} were measured in space ${stamp.name??'?'}; this scene expects ${space.name}`,{ids:[id],part,expected:space,actual:stamp});
 }
 const rect=rectOf(raw.rect??raw.value);
 if(!rect)raise('invalid-input',`${id} has no usable rectangle`,{ids:[id]});
 if(rect.width<0||rect.height<0)raise('invalid-input',`${id} has a negative size`,{ids:[id]});
 const movable=raw.movable!==false;
 if(movable&&(rect.width<EPSILON||rect.height<EPSILON))raise('degenerate-size',`${id} is smaller than ${EPSILON} scene units; treat zero-size things as fixed anchors or obstacles`,{ids:[id]});
 return {id,measured:freeze(copy(rect)),movable,parent:raw.parent??null,children:Array.isArray(raw.children)?[...raw.children]:[],
  extras:Object.fromEntries(PASS.filter(k=>raw[k]!==undefined).map(k=>[k,raw[k]])),text:raw.text??null,anchors,exact:raw.exact!==false};
};

/** Create a measured scene. `frame` is the Y-up rectangle of the visible scene (ecmanim camera space).
 * `safe` (default the frame) is the region every movable item must stay inside.
 * @example const scene=createScene({frame,items:[{id:'Text#1',rect}]});
 */
export const createScene=(options={})=>{
 const {frame,safe=frame,items=[],space=DEFAULT_SPACE}=options;
 if(!isRect(frame)||frame.width<=0||frame.height<=0)raise('invalid-input','frame must be a finite rectangle with a positive size');
 if(!isRect(safe)||safe.width<=0||safe.height<=0||safe.width>10000||safe.height>10000)raise('invalid-input','safe must be a finite rectangle, positive and at most 10000 scene units on a side');
 if(!Array.isArray(items))raise('invalid-input','items must be an array');
 const stored=new Map(),names=new Map(),ids=new Map();let counter=0,sizeHandle;
 const origin=copy(safe);
 const toL=r=>toContainerRect(r,origin),fromL=r=>fromContainerRect(r,origin);
 const seen=new Set();
 const parsed=items.map(raw=>{const item=normalize(raw,space,seen);seen.add(item.id);return item;});
 const movableIds=new Set(parsed.filter(i=>i.movable).map(i=>i.id));
 for(const item of parsed){
  if(item.parent&&movableIds.has(item.parent)&&item.movable)raise('nested-targets',`${item.id} is inside ${item.parent}; place the group or the child, not both`,{ids:[item.parent,item.id]});
  for(const child of item.children)if(movableIds.has(child)&&item.movable)raise('nested-targets',`${child} is inside ${item.id}; place the group or the child, not both`,{ids:[item.id,child]});
 }
 const movable=parsed.filter(i=>i.movable);
 if(movable.length>MAX_ITEMS)raise('limit-exceeded',`A scene places at most ${MAX_ITEMS} movable items; got ${movable.length}`,{limit:MAX_ITEMS,count:movable.length});
 if(movable.length<1)raise('invalid-input','A scene needs at least one movable item');
 for(const item of parsed){stored.set(item.id,item);if(item.movable){const name='o'+(++counter);names.set(item.id,name);ids.set(name,item.id);}}
 let layout;
 try{layout=createLayout({bounds:{width:safe.width,height:safe.height},objects:Object.fromEntries(movable.map(i=>[names.get(i.id),toL(i.measured)])),inset:0,minSize:EPSILON});}
 catch(error){raise(error?.problem??'invalid-input',String(error.message));}
 // Measured sizes are required, not preferred. One `distribute` pins up to 16 values exactly (min = max = the measurement).
 const sizeRules=(m,list)=>{
  const out=[];
  for(const key of ['width','height']){
   const refs=list.map(i=>m.object(names.get(i.id))[key]),values=list.map(i=>i.measured[key]);
   out.push(refs.length===1?equal(refs[0],values[0],{name:`size:${key}`}):distribute(refs,{total:values.reduce((a,b)=>a+b,0),min:values,max:values,name:`size:${key}`}));
  }
  return out;
 };
 const pinSizes=()=>{
  const list=[...stored.values()].filter(i=>i.movable);
  return layout.transaction(m=>{
   if(sizeHandle&&m.has(sizeHandle))m.remove(sizeHandle);
   const added=m.add(...sizeRules(m,list));
   if(added.ok)sizeHandle=added.handle;
  });
 };
 const first=pinSizes();
 if(!first.ok)raise(first.reason==='infeasible'?'infeasible':first.reason,first.message??'Measured sizes do not fit the safe region',{ids:movable.map(i=>i.id),...(first.reason==='infeasible'?{why:'an item is larger than the safe region'}:{})});
 const rectsOf=values=>Object.fromEntries(Object.entries(values).filter(([name])=>ids.has(name)).map(([name,r])=>[ids.get(name),fromL(r)]));
 const idPath=path=>typeof path==='string'?path.replace(/\bo\d+\b/g,n=>ids.get(n)??n):path;
 const mapConflict=c=>c&&{...c,edits:c.edits.map(e=>({...e,path:idPath(e.path)}))};
 const nameOf=id=>{if(!names.has(id))raise(stored.has(id)?'invalid-input':'unknown-target',stored.has(id)?`${id} is fixed; it has no solvable reference. Use scene.fixed(id)`:`Unknown id ${id}`,{ids:[id]});return names.get(id);};
 const wrap=(answer,extra,explain=true)=>{
  if(!answer.ok){
   const conflict=answer.conflict?mapConflict(answer.conflict):explain&&answer.reason==='infeasible'?mapConflict(layout.explainConflict()):undefined;
   const {values,draft,edits,...rest}=answer;
   return {...rest,outcome:'rejected',rects:rectsOf(values),...(conflict?{conflict}:{}),...extra};
  }
  const {values,edits,handle,change,...rest}=answer;
  return {...rest,rects:rectsOf(values),...(handle?{handle}:{}),...extra};
 };
 const guard=fn=>{try{return fn();}catch(error){return caught(error);}};
 let current=layout;
 const resolve=(id,name)=>{const item=stored.get(id);return resolveAnchor({rect:item.measured,text:item.text,anchors:item.anchors},name);};
 const scene={
  space:freeze({...space}),frame:freeze(copy(frame)),safe:freeze(copy(safe)),
  get layout(){return layout;},
  get ids(){return [...stored.values()].filter(i=>i.movable).map(i=>i.id);},
  get fixedIds(){return [...stored.values()].filter(i=>!i.movable).map(i=>i.id);},
  has:id=>stored.has(id),
  get rects(){return rectsOf(layout.values);},
  get measured(){return Object.fromEntries([...stored.values()].filter(i=>i.movable).map(i=>[i.id,copy(i.measured)]));},
  /** A layout-owned reference in container terms (top-left, Y-down): above means higher on screen. */
  ref:id=>current.object(nameOf(id)),
  /** Container-space edges of a fixed (non-movable) measurement, as plain numbers. */
  fixed:id=>{
   const item=stored.get(id);
   if(!item||item.movable)raise(item?'invalid-input':'unknown-target',item?`${id} is movable; use scene.ref(id)`:`Unknown id ${id}`,{ids:[id]});
   const r=toL(item.measured);
   return Object.freeze({id,rect:copy(item.measured),left:r.x,top:r.y,right:r.x+r.width,bottom:r.y+r.height,centerX:r.x+r.width/2,centerY:r.y+r.height/2});
  },
  toContainer:rect=>toL(rect),fromContainer:rect=>fromL(rect),
  add:(...groups)=>guard(()=>wrap(current.add(...groups))),
  remove:handle=>guard(()=>wrap(current.remove(handle))),
  replace:(handle,...groups)=>guard(()=>wrap(current.replace(handle,...groups))),
  /** Edit a corner in scene terms: `{x, y}` is the minimum corner. The size cannot be edited. */
  edit:(id,patch)=>guard(()=>{
   const name=nameOf(id);
   if(!patch||typeof patch!=='object'||!Object.keys(patch).length||Object.keys(patch).some(k=>!['x','y'].includes(k))||Object.values(patch).some(v=>!finite(v)))raise('invalid-input','edit accepts only finite x and/or y; measured sizes are fixed');
   const h=stored.get(id).measured.height,want={};
   if('x' in patch)want.x=patch.x-origin.x;
   if('y' in patch)want.y=origin.y+origin.height-(patch.y+h);
   const answer=current.edit(name,want),rects=answer.ok?rectsOf(answer.values):undefined;
   const wrapped=wrap(answer);
   if(!answer.ok)return wrapped;
   const got=rects[id],requested={...(('x' in patch)?{x:patch.x}:{}),...(('y' in patch)?{y:patch.y}:{})};
   const accepted=Object.fromEntries(Object.keys(requested).map(k=>[k,got[k]]));
   const adjusted=Object.keys(requested).some(k=>!near(requested[k],accepted[k]));
   return {...wrapped,outcome:adjusted?'adjusted':answer.outcome,requested,accepted};
  }),
  /** Rules (not applied) requiring edges or centers at scene coordinates. Keys: x/left, right, centerX, y/bottom, top, centerY. */
  pinRules:(id,at,{name}={})=>{
   const ref=scene.ref(id);
   if(!at||typeof at!=='object'||!Object.keys(at).length)raise('invalid-input','pin needs at least one of x, y, left, right, centerX, bottom, top, centerY');
   const rules=[],used=new Set(),label=(name??`pin:${id}`).slice(0,128);
   const table={x:['left',v=>v-origin.x],left:['left',v=>v-origin.x],right:['right',v=>v-origin.x],centerX:['centerX',v=>v-origin.x],
    y:['bottom',v=>origin.y+origin.height-v],bottom:['bottom',v=>origin.y+origin.height-v],top:['top',v=>origin.y+origin.height-v],centerY:['centerY',v=>origin.y+origin.height-v]};
   for(const [key,value] of Object.entries(at)){
    if(!table[key]||!finite(value))raise('invalid-input',`Cannot pin ${key}`,{key});
    const [edge,convert]=table[key];
    if(used.has(edge))raise('invalid-input',`pin names ${edge} twice`,{key});
    used.add(edge);rules.push(equal(ref[edge],convert(value),{name:label}));
   }
   return rules;
  },
  /** Require edges or centers at scene coordinates and keep the result. Release it with `remove(handle)`. */
  pin:(id,at,options)=>guard(()=>wrap(current.add(scene.pinRules(id,at,options)))),
  /** Rules (not applied) keeping an item inside a Y-up region. */
  contain:(id,region,options)=>{
   const ref=scene.ref(id),r=toL(region);
   return [atLeast(ref.left,r.x,options),atLeast(ref.top,r.y,options),atMost(ref.right,r.x+r.width,options),atMost(ref.bottom,r.y+r.height,options)];
  },
  /** Rules (not applied) making an item cover a Y-up region. */
  cover:(id,region,options)=>{
   const ref=scene.ref(id),r=toL(region);
   return [atMost(ref.left,r.x,options),atMost(ref.top,r.y,options),atLeast(ref.right,r.x+r.width,options),atLeast(ref.bottom,r.y+r.height,options)];
  },
  /** Resolve a typographic, rectangle or sampled anchor of one item. See the ecmanim guide. */
  anchor:(id,name)=>{
   if(!stored.has(id))return failure('unknown-target',`Unknown id ${id}`,{ids:[id]});
   const found=resolve(id,name);
   if(!found.ok)return {...found,outcome:'rejected',detail:{...found.detail,id}};
   const ref=names.has(id)?scene.ref(id):null;
   if(found.axis==='point')return {...found,id,x:ref?.[found.edgeX].plus(found.offsetX),y:ref?.[found.edgeY].plus(found.offsetY)};
   return {...found,id,expression:ref?.[found.edge].plus(found.offset)};
  },
  /** Rules (not applied) equalizing anchors on one axis: `align([['A','firstBaseline'],['B','firstBaseline']])`.
   * `optical:true` swaps layout edges for ink edges when a measurement has them. Missing metrics fail; they are never read as 0. */
  align:(specs,options={})=>{
   if(!Array.isArray(specs)||specs.length<2)return failure('invalid-input','align needs at least two [id, anchor] pairs');
   const out=[],fallback=[];let axis;
   for(const [id,raw] of specs){
    let name=raw;
    if(options.optical&&stored.has(id)){
     const ink={'edge:left':'inkLeft','edge:right':'inkRight','edge:top':'inkTop','edge:bottom':'inkBottom'}[raw];
     if(ink){const probe=scene.anchor(id,ink);if(probe.ok)name=ink;else if(options.optical==='strict')return probe;else fallback.push({id,anchor:raw,reason:probe.reason});}
    }
    const a=scene.anchor(id,name);
    if(!a.ok)return a;
    if(a.axis==='point')return failure('invalid-input',`${name} is a point; use attach`,{id});
    if(axis&&a.axis!==axis)return failure('invalid-input','align needs anchors on one axis',{ids:specs.map(s=>s[0])});
    axis=a.axis;out.push(a.expression);
   }
   const {optical,...rest}=options;
   return {ok:true,rules:share(out,{name:options.name??`align:${specs.map(s=>s.join('.')).join('=')}`.slice(0,128),...rest}),axis,fallback};
  },
  /** Rules (not applied) binding one anchor to another, optionally offset (`dx` right, `dy` down on screen). */
  attach:(a,b,options={})=>{
   const {dx=0,dy=0,axis='both',name,...pref}=options,x=scene.anchor(...a),y=scene.anchor(...b);
   if(!x.ok)return x;if(!y.ok)return y;
   const label=name??`attach:${a.join('.')}=${b.join('.')}`.slice(0,128);
   if(x.axis==='point'&&y.axis==='point'){
    const rules=[];
    if(axis!=='y')rules.push(equal(x.x,y.x.plus(dx),{name:label,...pref}));
    if(axis!=='x')rules.push(equal(x.y,y.y.plus(dy),{name:label,...pref}));
    return {ok:true,rules,sampled:x.kind==='sampled'||y.kind==='sampled'};
   }
   if(x.axis===y.axis&&x.axis!=='point')return {ok:true,rules:equal(x.expression,y.expression.plus(x.axis==='x'?dx:dy),{name:label,...pref}),sampled:false};
   return failure('invalid-input','attach needs two points or two anchors on the same axis',{anchors:[a,b]});
  },
  transaction:(fn,options)=>guard(()=>{const answer=layout.transaction(m=>{const before=current;current=m;try{return fn(scene);}finally{current=before;}},{diagnose:true,...options});return wrap(answer,undefined,options?.diagnose!==false);}),
  simulate:(fn,options)=>guard(()=>{const answer=layout.simulate(m=>{const before=current;current=m;try{return fn(scene);}finally{current=before;}},{diagnose:true,...options});return wrap(answer,undefined,options?.diagnose!==false);}),
  explainConflict:()=>mapConflict(layout.explainConflict()),
  undo:()=>wrap(layout.undo()),redo:()=>wrap(layout.redo()),
  /** Add a measurement. All-or-nothing: a failure leaves the scene as it was. */
  insert:raw=>guard(()=>{
   const item=normalize(raw,space,new Set(stored.keys()));
   if(item.movable&&[...stored.values()].filter(i=>i.movable).length>=MAX_ITEMS)raise('limit-exceeded',`A scene places at most ${MAX_ITEMS} movable items`,{limit:MAX_ITEMS});
   if(!item.movable){stored.set(item.id,item);return {ok:true,outcome:'applied',rects:scene.rects};}
   const name='o'+(++counter);
   stored.set(item.id,item);names.set(item.id,name);ids.set(name,item.id);
   const answer=layout.transaction(m=>{
    if(sizeHandle&&m.has(sizeHandle))m.remove(sizeHandle);
    const added=m.addObject(name,toL(item.measured));
    if(!added.ok)return;
    const list=[...stored.values()].filter(i=>i.movable),rules=m.add(...sizeRules(m,list));
    if(rules.ok)sizeHandle=rules.handle;
   });
   if(!answer.ok){stored.delete(item.id);names.delete(item.id);ids.delete(name);}
   return wrap(answer);
  }),
  /** Remove an item. Rules that mention it are dropped with it and stale references to it stay invalid. */
  delete:id=>guard(()=>{
   if(!stored.has(id))raise('unknown-target',`Unknown id ${id}`,{ids:[id]});
   const item=stored.get(id);
   if(!item.movable){stored.delete(id);return {ok:true,outcome:'applied',rects:scene.rects};}
   if([...stored.values()].filter(i=>i.movable).length<2)raise('invalid-input','A scene needs at least one movable item');
   const name=names.get(id);
   const answer=layout.transaction(m=>{
    m.deleteObject(name);
    const list=[...stored.values()].filter(i=>i.movable&&i.id!==id),rules=m.add(...sizeRules(m,list));
    if(rules.ok)sizeHandle=rules.handle;
   });
   if(answer.ok){stored.delete(id);names.delete(id);ids.delete(name);}
   return wrap(answer);
  }),
  /** The accepted geometry as an immutable plan. Pure: nothing is applied or measured. */
  plan:(options={})=>{
   const rects=scene.rects,out=[];
   for(const item of stored.values()){
    if(!item.movable)continue;
    const to=rects[item.id],from=item.measured;
    // Solver noise below the feasibility tolerance is not a move: report the measured value exactly.
    const snap=(v,w)=>Math.abs(v-w)<=EPSILON?w:v;
    const snapped={x:snap(to.x,from.x),y:snap(to.y,from.y),width:from.width,height:from.height};
    if(!near(to.width,from.width,1e-5)||!near(to.height,from.height,1e-5))return failure('size-changed',`${item.id} changed size`,{ids:[item.id]});
    out.push({id:item.id,from:copy(from),to:snapped,delta:{dx:snapped.x-from.x,dy:snapped.y-from.y},carries:[...item.children],...item.extras});
   }
   const moved=out.filter(p=>p.delta.dx!==0||p.delta.dy!==0).map(p=>p.id);
   const diagnostics=[];
   for(const p of out)if(p.to.x<safe.x-1e-6||p.to.y<safe.y-1e-6||p.to.x+p.to.width>safe.x+safe.width+1e-6||p.to.y+p.to.height>safe.y+safe.height+1e-6)diagnostics.push({severity:'error',reason:'outside-safe-area',category:'conflict',ids:[p.id]});
   return freeze({ok:true,version:1,space:{...space},frame:copy(frame),safe:copy(safe),items:out,moved,diagnostics,...(options.label?{label:options.label}:{})});
  }
 };
 return scene;
};

/** Apply a plan to a scene all-or-nothing. `io.measure(id)` returns the current rectangle (or null),
 * `io.write(id, rect, item)` moves one object (a group once, never its descendants again).
 * Geometry that changed since measurement, an unknown target, or a failed write leaves everything as it was.
 * @example applyPlan(scene.plan(),{measure:id=>measure(id),write:(id,rect)=>move(id,rect)});
 */
export const applyPlan=(plan,io)=>{
 if(!plan||plan.ok!==true||!Array.isArray(plan.items))return failure('invalid-input','applyPlan needs an accepted plan');
 if(!io||typeof io.measure!=='function'||typeof io.write!=='function')return failure('invalid-input','applyPlan needs io.measure and io.write');
 const eps=io.epsilon??1e-6,stale=[],missing=[];
 for(const item of plan.items){
  let now;
  try{now=rectOf(io.measure(item.id));}catch(error){return failure('solver-threw',`measure threw for ${item.id}: ${error?.message}`,{ids:[item.id]});}
  if(!now)missing.push(item.id);
  else if(!sameRect(now,item.from,eps))stale.push({id:item.id,expected:item.from,actual:copy(now)});
 }
 if(missing.length)return failure('unknown-target','Some planned objects are no longer measurable',{ids:missing},{applied:[]});
 if(stale.length)return failure('stale-measurement','Geometry changed between measurement and application; re-measure and plan again',{ids:stale.map(s=>s.id),changed:stale},{applied:[]});
 const done=[];
 for(const item of plan.items){
  if(!plan.moved.includes(item.id))continue;
  try{io.write(item.id,copy(item.to),item);done.push(item);}
  catch(error){
   const failed=[];
   for(const back of [item,...done.reverse()]){try{io.write(back.id,copy(back.from),back);}catch(e){failed.push(back.id);}}
   return failure('apply-failed',`Writing ${item.id} failed: ${error?.message??error}`,{ids:[item.id],restored:!failed.length,...(failed.length?{unrestored:failed}:{})},{applied:[]});
  }
 }
 return {ok:true,outcome:done.length?'applied':'unchanged',applied:done.map(i=>i.id)};
};
