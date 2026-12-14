// Collision-free placement around obstacles and exclusion regions (constrain#33).
//
// Axis-aligned non-overlap is a disjunction: a is left of, right of, above or below b. A fixed order
// picks one disjunct for every pair, which is affine. This module searches the disjuncts instead:
// a best-first search over side choices where every node is one ordinary affine solve. Adding a choice can
// only raise the cost, so the first node without a collision is a minimum-displacement answer within the
// budget. The problem is discrete and non-affine as a whole; nothing here claims otherwise.
import {atLeast,atMost,equal} from '../model/index.mjs';
import {createScene,failure,caught,EPSILON,DEFAULT_SPACE,fingerprintOf} from './ecmanim-scene.mjs';

export const SIDES=Object.freeze(['left','right','above','below']);
export const DEFAULT_NODES=200;
const TOL=1e-6;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const isRect=r=>r&&['x','y','width','height'].every(k=>finite(r[k]));
const PIN_KEYS=['x','y','left','right','top','bottom','centerX','centerY'];
/** The Y-up rectangle a pin asks for, from a measured rectangle. Every pin key counts: `x`/`left`, `right`, `centerX`, `y`/`bottom`, `top`, `centerY`.
 * Returns `{rect, full}` (full: both axes are decided), `{conflict:true}` when the keys disagree, or `{error}` for an unknown key. */
export const pinnedRect=(m,at)=>{
 const xs=[],ys=[];
 for(const [k,v] of Object.entries(at??{})){
  if(!PIN_KEYS.includes(k)||!finite(v))return {error:`Cannot pin ${k}`};
  if(k==='x'||k==='left')xs.push(v);else if(k==='right')xs.push(v-m.width);else if(k==='centerX')xs.push(v-m.width/2);
  else if(k==='y'||k==='bottom')ys.push(v);else if(k==='top')ys.push(v-m.height);else ys.push(v-m.height/2);
 }
 if(!xs.length&&!ys.length)return {error:'A pin needs at least one of '+PIN_KEYS.join(', ')};
 const agree=l=>l.every(v=>Math.abs(v-l[0])<=TOL);
 if(!agree(xs)||!agree(ys))return {conflict:true};
 return {rect:{x:xs.length?xs[0]:m.x,y:ys.length?ys[0]:m.y,width:m.width,height:m.height},full:xs.length>0&&ys.length>0};
};

/** Does an `allowOverlap` list permit these two ids? Entries are `[a, b]`; `'*'` matches any id. */
const allowed=(list,a,b)=>(list??[]).some(([x,y])=>(x===a&&y===b)||(x===b&&y===a)||(x==='*'&&(y===a||y===b))||(y==='*'&&(x===a||x===b)));
const overlapping=(a,b,clear)=>!(a.x+a.width+clear<=b.x+TOL||b.x+b.width+clear<=a.x+TOL||a.y+a.height+clear<=b.y+TOL||b.y+b.height+clear<=a.y+TOL);
const cost=(a,b)=>(Math.abs(a.pref-b.pref)>1e-9?a.pref-b.pref:Math.abs(a.disp-b.disp)>1e-9?a.disp-b.disp:a.depth-b.depth||a.seq-b.seq);

/** Independent verifier: check rectangles (for example re-measured projected bounds) against a problem.
 * It never uses the solver, so it can audit any strategy and any placement from elsewhere.
 * @example checkPlacements(problem,{A:rectA,B:rectB})
 */
export const checkPlacements=(problem,rects)=>{
 const {frame,safe=frame,items=[],obstacles=[],exclusions=[],allowOverlap=[],clearance=0,itemGap=clearance}=problem;
 const violations=[],allowedOverlaps=[];
 const moving=items.filter(i=>i.movable!==false),fixed=[...items.filter(i=>i.movable===false).map(i=>({id:i.id,rect:i.rect})),...obstacles.map((o,i)=>({id:o.id??`obstacle:${i}`,rect:o.rect})),...exclusions.map((r,i)=>({id:`exclusion:${i}`,rect:r.rect??r}))];
 for(const it of moving){
  const r=rects[it.id];
  if(!isRect(r)){violations.push({reason:'unknown-target',ids:[it.id]});continue;}
  if(Math.abs(r.width-it.rect.width)>1e-5||Math.abs(r.height-it.rect.height)>1e-5)violations.push({reason:'size-changed',ids:[it.id]});
  if(r.x<safe.x-TOL||r.y<safe.y-TOL||r.x+r.width>safe.x+safe.width+TOL||r.y+r.height>safe.y+safe.height+TOL)violations.push({reason:'outside-safe-area',ids:[it.id]});
 }
 const pairs=[];
 for(let i=0;i<moving.length;i++){
  for(let j=i+1;j<moving.length;j++)pairs.push([moving[i].id,moving[j].id,rects[moving[i].id],rects[moving[j].id],itemGap]);
  for(const f of fixed)pairs.push([moving[i].id,f.id,rects[moving[i].id],f.rect,clearance]);
 }
 for(const [a,b,ra,rb,clear] of pairs){
  if(!isRect(ra)||!isRect(rb))continue;
  if(!overlapping(ra,rb,clear))continue;
  (allowed(allowOverlap,a,b)?allowedOverlaps:violations).push({reason:'overlap',ids:[a,b]});
 }
 return {ok:!violations.length,violations,allowedOverlaps};
};

const displacement=(rects,scene)=>{
 let d=0;
 for(const [id,from] of Object.entries(scene.measured)){const r=rects[id];d+=Math.abs(r.x-from.x)+Math.abs(r.y-from.y);}
 return d;
};

/** Place movable items so that none overlaps an obstacle, an exclusion region or another item, with minimum movement.
 * Strategies: `search` (default, best-first over side choices), `greedy` (sequential nearest free spot, no optimality claim)
 * and `fixed-order` (one affine stack along an axis that ignores obstacles). Returns accepted geometry; nothing is applied.
 * @example placeAround({frame,items:[{id:'A',rect}],obstacles:[{rect}],clearance:.1})
 */
export const placeAround=problem=>{
 try{return run(problem);}catch(error){return caught(error);}
};

const prepare=problem=>{
 if(!problem||typeof problem!=='object')return failure('invalid-input','placeAround needs a problem object');
 const {frame,safe,items,obstacles=[],exclusions=[],space=DEFAULT_SPACE,clearance=0,itemGap=clearance}=problem;
 if(!finite(clearance)||clearance<0||!finite(itemGap)||itemGap<0)return failure('invalid-input','clearance and itemGap are finite and not negative');
 const statics=[];
 for(const [i,o] of obstacles.entries()){
  if(!isRect(o?.rect))return failure('unsupported-geometry','An obstacle needs a rectangle (an envelope for rotated or curved shapes)',{index:i});
  statics.push({id:o.id??`obstacle:${i}`,rect:o.rect,movable:false,exact:o.exact!==false});
 }
 for(const [i,e] of exclusions.entries()){
  const rect=e?.rect??e;
  if(!isRect(rect))return failure('unsupported-geometry','An exclusion region needs a rectangle',{index:i});
  statics.push({id:`exclusion:${i}`,rect,movable:false,exact:e?.exact!==false});
 }
 if(!Array.isArray(items))return failure('invalid-input','items must be an array');
 const all=[...items,...statics];
 const conservative=all.filter(i=>i.exact===false).map(i=>i.id);
 const scene=createScene({frame,safe,space,items:all.map(({id,rect,movable,exact,z,rotation,scale,name,children,parent,text,anchors})=>({id,rect,movable,exact,z,rotation,scale,name,children,parent,text,anchors}))});
 return {scene,conservative,statics:statics.map(s=>s.id),clearance,itemGap};
};

const run=problem=>{
 const prepared=prepare(problem);
 if(prepared.ok===false)return prepared;
 const {scene,conservative,clearance,itemGap}=prepared;
 const {strategy='search',allowOverlap=[],prefer=[],pins={},rules,limits={}}=problem;
 const maxNodes=limits.nodes??DEFAULT_NODES;
 if(!['search','greedy','fixed-order'].includes(strategy))return failure('invalid-input',`Unknown strategy ${strategy}`);
 const movable=scene.ids,staticIds=[...scene.fixedIds],fixedRects=new Map(staticIds.map(id=>[id,scene.toContainer(scene.fixed(id).rect)]));
 for(const id of Object.keys(pins))if(!movable.includes(id))return failure('unknown-target',`Cannot pin ${id}`,{ids:[id]});
 for(const p of prefer)if(!movable.includes(p.id)||!finite(p.near?.x)||!finite(p.near?.y))return failure('invalid-input','Each preference needs a movable id and a finite near point',{id:p.id});
 const base=s=>{
  const out=[];
  for(const [id,at] of Object.entries(pins))out.push(...s.pinRules(id,at));
  if(typeof rules==='function'){const more=rules(s);if(more)out.push(...[more].flat(Infinity));}
  for(const p of prefer){
   const ref=s.ref(p.id),c=s.toContainer({x:p.near.x-s.measured[p.id].width/2,y:p.near.y-s.measured[p.id].height/2,width:s.measured[p.id].width,height:s.measured[p.id].height});
   out.push(equal(ref.centerX,c.x+c.width/2,{strength:'weak',weight:p.weight??1}),equal(ref.centerY,c.y+c.height/2,{strength:'weak',weight:p.weight??1}));
  }
  return out;
 };
 const prefError=rects=>prefer.reduce((sum,p)=>{const r=rects[p.id];return sum+(p.weight??1)*(Math.abs(r.x+r.width/2-p.near.x)+Math.abs(r.y+r.height/2-p.near.y));},0);
 const finish=(rects,extra)=>{
  const committed=extra.rules.length?scene.add(extra.rules):{ok:true};
  if(!committed.ok)return failure('plan-rejected','The chosen arrangement could not be committed',{reason:committed.reason});
  const plan=scene.plan();
  if(!plan.ok)return plan;
  const placements=plan.items.map(i=>({id:i.id,rect:i.to,from:i.from,delta:i.delta}));
  const verify=checkPlacements({...problem,frame:scene.frame,safe:scene.safe},Object.fromEntries(plan.items.map(i=>[i.id,i.to])));
  return {ok:true,outcome:plan.moved.length?'planned':'unchanged',strategy,placements,rects:Object.fromEntries(placements.map(p=>[p.id,p.rect])),plan,scene,
   score:{displacement:displacement(scene.rects,scene),preference:prefError(scene.rects)},verified:verify.ok,violations:verify.violations,allowedOverlaps:verify.allowedOverlaps,
   ...(conservative.length?{conservative,notes:['Envelope rectangles are conservative: free space inside a rotated shape is treated as occupied.']}:{}),...extra.report};
 };
 if(strategy==='fixed-order')return fixedOrder(scene,{problem,base,clearance:itemGap,finish});
 if(strategy==='greedy')return greedy(scene,{problem,base,movable,fixedRects,clearance,itemGap,allowOverlap,finish,pins});
 return search(scene,{problem,base,movable,fixedRects,clearance,itemGap,allowOverlap,maxNodes,finish,prefError});
};

/** Pins that cannot all hold, found before any search: two fully pinned items that overlap, or one pinned onto an obstacle.
 * The explanation names the pin rules, like the core's `explainConflict`. */
const pinClash=(scene,pins,fixedRects,movable,itemGap,clearance,allowOverlap)=>{
 const full=new Map();
 for(const [id,at] of Object.entries(pins)){
  const found=pinnedRect(scene.measured[id],at);
  if(found.error)return failure('invalid-input',found.error,{ids:[id]});
  if(found.conflict)return failure('infeasible',`The pin for ${id} asks for two different positions`,{stage:'pins',ids:[id],conflict:{rules:[{name:`pin:${id}`}]}});
  if(found.full)full.set(id,scene.toContainer(found.rect));
 }
 const ids=[...full.keys()];
 for(let i=0;i<ids.length;i++){
  for(let j=i+1;j<ids.length;j++)if(!allowed(allowOverlap,ids[i],ids[j])&&overlapping(full.get(ids[i]),full.get(ids[j]),itemGap))
   return failure('infeasible',`The pins for ${ids[i]} and ${ids[j]} put them on top of each other`,{stage:'pins',ids:[ids[i],ids[j]],conflict:{rules:[{name:`pin:${ids[i]}`},{name:`pin:${ids[j]}`}]}});
  for(const [fid,r] of fixedRects)if(!allowed(allowOverlap,ids[i],fid)&&overlapping(full.get(ids[i]),r,clearance))
   return failure('infeasible',`The pin for ${ids[i]} puts it on ${fid}`,{stage:'pins',ids:[ids[i],fid],conflict:{rules:[{name:`pin:${ids[i]}`}]}});
 }
 void movable;
 return null;
};

const sideRule=(scene,a,b,side,gap,fixedRects)=>{
 const ra=scene.ref(a),sb=fixedRects.get(b),name=`avoid:${a}|${b}:${side}`.slice(0,128),opt={name};
 if(sb){
  if(side==='left')return atMost(ra.right,sb.x-gap,opt);
  if(side==='right')return atLeast(ra.left,sb.x+sb.width+gap,opt);
  if(side==='above')return atMost(ra.bottom,sb.y-gap,opt);
  return atLeast(ra.top,sb.y+sb.height+gap,opt);
 }
 const rb=scene.ref(b);
 if(side==='left')return atMost(ra.right,rb.left.minus(gap),opt);
 if(side==='right')return atLeast(ra.left,rb.right.plus(gap),opt);
 if(side==='above')return atMost(ra.bottom,rb.top.minus(gap),opt);
 return atLeast(ra.top,rb.bottom.plus(gap),opt);
};

const search=(scene,{problem,base,movable,fixedRects,clearance,itemGap,allowOverlap,maxNodes,finish,prefError})=>{
 const toL=rects=>Object.fromEntries(Object.entries(rects).map(([id,r])=>[id,scene.toContainer(r)]));
 const safeLimit={w:scene.safe.width,h:scene.safe.height};
 // Pair table in a fixed order: movable index first, then other movable, then statics in input order.
 const pairs=[];
 for(let i=0;i<movable.length;i++){
  for(let j=i+1;j<movable.length;j++)if(!allowed(allowOverlap,movable[i],movable[j]))pairs.push({a:movable[i],b:movable[j],gap:itemGap,fixed:false});
  for(const id of fixedRects.keys())if(!allowed(allowOverlap,movable[i],id))pairs.push({a:movable[i],b:id,gap:clearance,fixed:true});
 }
 const trail=[];let sequence=0,evaluations=0,unknown=false;
 const record=(entry)=>{if(trail.length<64)trail.push(entry);};
 const viable=(pair,side)=>{ // cheap static pruning: does a placement on that side fit inside the safe region at all?
  if(!pair.fixed)return true;
  const sb=fixedRects.get(pair.b),m=scene.measured[pair.a],w=m.width,h=m.height;
  if(side==='left')return sb.x-pair.gap-w>=-TOL;
  if(side==='right')return sb.x+sb.width+pair.gap+w<=safeLimit.w+TOL;
  if(side==='above')return sb.y-pair.gap-h>=-TOL;
  return sb.y+sb.height+pair.gap+h<=safeLimit.h+TOL;
 };
 const evaluate=(choices,depth)=>{
  evaluations++;
  const group=[...base(scene),...choices.map(c=>sideRule(scene,c.pair.a,c.pair.b,c.side,c.pair.gap,fixedRects))];
  const answer=scene.simulate(s=>{if(group.length)s.add(group);},{diagnose:false});
  const label=choices.map(c=>`${c.pair.a} ${c.side} of ${c.pair.b}`);
  if(!answer.ok){
   if(answer.reason==='limit-exceeded'){unknown=true;record({choices:label,status:'limit-exceeded'});}
   else record({choices:label,status:'infeasible'});
   return {answer};
  }
  const rects=answer.rects,local=toL(rects);
  const depth_=(p)=>{const x=local[p.a],y=p.fixed?fixedRects.get(p.b):local[p.b];return Math.max(0,Math.min(x.x+x.width+p.gap,y.x+y.width+p.gap)-Math.max(x.x,y.x))*Math.max(0,Math.min(x.y+x.height+p.gap,y.y+y.height+p.gap)-Math.max(x.y,y.y));};
  // Branch on the worst collision first: it prunes the tree fastest. Ties keep the pair table order.
  const violated=pairs.filter(p=>!choices.some(c=>c.pair===p)).filter(p=>overlapping(local[p.a],p.fixed?fixedRects.get(p.b):local[p.b],p.gap)).map((p,i)=>({p,i,area:depth_(p)})).sort((u,v)=>v.area-u.area||u.i-v.i).map(u=>u.p);
  const node={choices,depth,seq:sequence++,disp:displacement(rects,scene),pref:prefError(rects),rects,violated};
  record({choices:label,status:violated.length?'colliding':'accepted',displacement:node.disp,...(violated.length?{collisions:violated.map(p=>[p.a,p.b])}:{})});
  return {node};
 };
 // Root: required rules only. An infeasible root has no arrangement at all, so explain it.
 const root=evaluate([],0);
 if(!root.node){
  const why=scene.simulate(s=>{const g=base(s);if(g.length)s.add(g);});
  return failure('infeasible','The required rules, pins and safe region cannot all hold',{stage:'root',conflict:why.conflict??null},{strategy:'search',candidates:trail,nodes:evaluations});
 }
 // The required rules hold; if two full pins still sit on each other, say which rules clash instead of searching in vain.
 const clash=pinClash(scene,problem.pins??{},fixedRects,movable,itemGap,clearance,allowOverlap);
 if(clash)return {...clash,strategy:'search',candidates:trail,nodes:evaluations};
 const open=[root.node];
 const done=(node,optimal,extra)=>finish(node.rects,{rules:[...base(scene),...node.choices.map(c=>sideRule(scene,c.pair.a,c.pair.b,c.side,c.pair.gap,fixedRects))],
  report:{nodes:evaluations,choices:node.choices.map(c=>({a:c.pair.a,b:c.pair.b,side:c.side})),candidates:trail,optimal:optimal&&!unknown,exhaustive:false,...extra}});
 while(open.length){
  open.sort(cost);
  const node=open.shift();
  if(!node.violated.length)return done(node,true);
  const pair=node.violated[0];
  for(const side of SIDES){
   if(!viable(pair,side)){record({choices:[...node.choices.map(c=>`${c.pair.a} ${c.side} of ${c.pair.b}`),`${pair.a} ${side} of ${pair.b}`],status:'does-not-fit'});continue;}
   if(evaluations>=maxNodes){
    // A collision-free node may already be waiting in the open set. It is a valid arrangement, just not proved minimal.
    const waiting=open.filter(n=>!n.violated.length).sort(cost)[0];
    if(waiting)return done(waiting,false,{budgetStopped:true});
    return failure('budget-exhausted',`Search stopped after ${maxNodes} solves without a collision-free arrangement; this is not a proof of infeasibility`,{limit:maxNodes,frontier:open.length+1},{strategy:'search',candidates:trail,nodes:evaluations});
   }
   const child=evaluate([...node.choices,{pair,side}],node.depth+1);
   if(child.node)open.push(child.node);
  }
 }
 if(unknown)return failure('budget-exhausted','Some arrangements exceeded the rule limit, so infeasibility is not proved',{limit:64},{strategy:'search',candidates:trail,nodes:evaluations});
 return failure('infeasible','Every way of separating the colliding items has been tried and none fits',{stage:'search'},{strategy:'search',candidates:trail,nodes:evaluations});
};

const greedy=(scene,{problem,movable,fixedRects,clearance,itemGap,allowOverlap,finish,pins})=>{
 void movable;
 const W=scene.safe.width,H=scene.safe.height,placed=new Map();
 const blockers=()=>[...[...fixedRects].map(([id,r])=>({id,r,gap:clearance})),...[...placed].map(([id,r])=>({id,r,gap:itemGap}))];
 const order=problem.items.filter(i=>i.movable!==false).map(i=>i.id);
 // Pinned items go first and never move; a pin that cannot be honoured rejects the whole answer.
 for(const id of order.filter(id=>pins[id])){
  const found=pinnedRect(scene.measured[id],pins[id]);
  if(found.error)return failure('invalid-input',found.error,{ids:[id]},{strategy:'greedy'});
  if(found.conflict)return failure('infeasible',`The pin for ${id} asks for two different positions`,{stage:'pins',ids:[id],conflict:{rules:[{name:`pin:${id}`}]}},{strategy:'greedy'});
  const c=scene.toContainer(found.rect);
  if(c.x<-TOL||c.y<-TOL||c.x+c.width>W+TOL||c.y+c.height>H+TOL)return failure('infeasible',`The pin for ${id} is outside the safe region`,{stage:'pins',ids:[id],conflict:{rules:[{name:`pin:${id}`}]}},{strategy:'greedy'});
  const hit=blockers().find(b=>!allowed(allowOverlap,id,b.id)&&overlapping(c,b.r,b.gap));
  if(hit)return failure('infeasible',`The pin for ${id} collides with ${hit.id}`,{stage:'pins',ids:[id,hit.id],conflict:{rules:[{name:`pin:${id}`}]}},{strategy:'greedy'});
  placed.set(id,c);
 }
 for(const id of order.filter(id=>!pins[id])){
  const m=scene.toContainer(scene.measured[id]),w=m.width,h=m.height;
  const clamp=(x,y)=>({x:Math.min(Math.max(x,0),W-w),y:Math.min(Math.max(y,0),H-h),width:w,height:h});
  const xs=[m.x],ys=[m.y];
  for(const b of blockers()){xs.push(b.r.x-b.gap-w,b.r.x+b.r.width+b.gap);ys.push(b.r.y-b.gap-h,b.r.y+b.r.height+b.gap);}
  const candidates=[];for(const x of xs)for(const y of ys)candidates.push(clamp(x,y));
  let best;
  for(const c of candidates){
   if(blockers().some(b=>!allowed(allowOverlap,id,b.id)&&overlapping(c,b.r,b.gap)))continue;
   const d=Math.abs(c.x-m.x)+Math.abs(c.y-m.y);
   if(!best||d<best.d-1e-9)best={c,d};
  }
  if(!best)return failure('unresolved',`Greedy placement found no free spot for ${id}; this is not a proof that none exists`,{ids:[id],placed:[...placed.keys()]},{strategy:'greedy'});
  placed.set(id,best.c);
 }
 const rules=[];
 for(const [id,c] of placed){
  const s=scene.fromContainer(c);
  rules.push(...scene.pinRules(id,{x:s.x,y:s.y},{name:`greedy:${id}`}));
 }
 return finish(null,{rules,report:{nodes:0,optimal:false,candidates:[]}});
};

const fixedOrder=(scene,{problem,base,clearance,finish})=>{
 const axis=problem.axis==='x'?'x':'y';
 const ids=scene.ids.slice();
 const keyOf=id=>{const r=scene.measured[id];return axis==='y'?-(r.y+r.height/2):r.x+r.width/2;};
 ids.sort((p,q)=>keyOf(p)-keyOf(q)||ids.indexOf(p)-ids.indexOf(q));
 const rules=[...base(scene)];
 for(let i=1;i<ids.length;i++){
  const a=scene.ref(ids[i-1]),b=scene.ref(ids[i]),name=`order:${ids[i-1]}<${ids[i]}`.slice(0,128);
  rules.push(axis==='y'?atLeast(b.top,a.bottom.plus(clearance),{name}):atLeast(b.left,a.right.plus(clearance),{name}));
 }
 const probe=scene.simulate(s=>{if(rules.length)s.add(rules);});
 if(!probe.ok)return failure('infeasible','The fixed order cannot hold inside the safe region',{conflict:probe.conflict??null},{strategy:'fixed-order'});
 return finish(probe.rects,{rules,report:{nodes:1,order:ids,optimal:false,candidates:[],note:'A fixed order separates the items from each other only. Obstacles and exclusions are not considered; read violations.'}});
};

/** An ecmanim placement solver: `(problem) => { ok: true, placements } | { ok: false, reason, ... }`.
 * It plugs into ecmanim's `planPlacement({ solver })` without importing ecmanim: the problem is read structurally
 * (camera space, Y-up, minimum corner) and answered in the same space. Fixed items are obstacles.
 * @example planPlacement(targets,{solver:createPlacementSolver({clearance:.1})})
 */
export const createPlacementSolver=(options={})=>{
 const {fingerprint,...rest}=options;
 const solver=problem=>{
  const result=placeAround({...rest,frame:problem.frame,safe:problem.safe??problem.frame,space:problem.space,
   items:problem.items.map(i=>({id:i.id,rect:i.rect,movable:i.movable!==false}))});
  if(!result.ok){const {ok,reason,category,detail,message}=result;return {ok,reason,category,...(detail===undefined?{}:{detail}),message};}
  return {ok:true,placements:result.placements.map(p=>({id:p.id,rect:{...p.rect}}))};
 };
 solver.fingerprint=typeof fingerprint==='string'?fingerprint:fingerprintOf('constrain-placement',rest);
 return solver;
};
