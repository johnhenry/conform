// Stable label motion with lookahead, and honest clearance checks (constrain#38).
//
// A sequence of valid stills can still flicker: a label that flips sides every other frame is valid at each sample and bad on screen. The planner
// takes a list of timed samples (labels with anchors, obstacles) and chooses a side assignment per sample from the candidates the label placer
// (constrain#34) can solve, minimising displacement plus a transition cost between neighbouring samples: side switches, a quadratic smoothness term,
// a soft speed limit and a minimum dwell. Strategies differ in how far they look ahead: `frame-local` (previous placement and hysteresis only),
// `lookahead` (a receding window of N samples) and `sequence` (the whole list, optimal for this cost). A candidate that overlaps or leaves the safe
// area is never a candidate, so required readability always beats soft continuity. Everything is deterministic and bounded by a budget.
//
// `checkClearance` checks the paths between samples. It reports what sampling at several frame rates saw (evidence, never proof) separately from
// an exact test that holds only if the renderer moves linearly between your keyframes.
import {createLabelPlacer} from './ecmanim-labels.mjs';
import {failure,caught,categoryOf,DEFAULT_SPACE} from './ecmanim-scene.mjs';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
const SIDES=['right','left','above','below'];
const center=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const DEFAULTS=Object.freeze({displacement:1,sideSwitch:2,smooth:.5,speed:50,dwell:2});

const prepare=raw=>{
 const o={sides:SIDES,gap:.1,strategy:'lookahead',window:6,minDwell:0,hysteresis:0,maxCandidates:24,holdOnInfeasible:true,...raw};
 if(!Array.isArray(o.samples)||!o.samples.length)bad('invalid-input','samples must be a non-empty list');
 if(!o.frame||![o.frame.x,o.frame.y,o.frame.width,o.frame.height].every(finite))bad('invalid-input','frame must be a finite rectangle');
 if(!['frame-local','lookahead','sequence'].includes(o.strategy))bad('invalid-input','strategy accepts frame-local, lookahead or sequence');
 if(!Number.isInteger(o.window)||o.window<1)bad('invalid-input','window must be a positive integer');
 if(!Array.isArray(o.sides)||!o.sides.length||o.sides.some(s=>!SIDES.includes(s)))bad('invalid-input',`sides is a list of ${SIDES.join(', ')}`);
 for(const k of ['minDwell','hysteresis','gap'])if(!finite(o[k])||o[k]<0)bad('invalid-input',`${k} must be zero or more`);
 o.weights={...DEFAULTS,...(o.weights??{})};
 o.limits={...(o.limits??{})};
 let last=-Infinity;
 for(const [i,s] of o.samples.entries()){
  if(!finite(s.time)||s.time<last)bad('invalid-input',`samples[${i}].time must be finite and not go back`,{index:i});
  last=s.time;
  if(!Array.isArray(s.labels))bad('invalid-input',`samples[${i}].labels must be a list`,{index:i});
 }
 return o;
};

const combos=(n,sides,max)=>{
 const out=[],pick=[];let total=1;for(let i=0;i<n;i++)total*=sides.length;
 const walk=i=>{if(out.length>=max)return;if(i===n){out.push([...pick]);return;}for(const s of sides){pick[i]=s;walk(i+1);if(out.length>=max)return;}};
 walk(0);
 return {list:out,truncated:total>out.length};
};

/** Plan label placements over a sequence of timed samples.
 * Options: `frame`, `safe`, `space`, `samples` (`[{ time, labels: [{ id, rect, anchor, side? }], obstacles?, cut? }]`), `sides`, `gap`, `offset`,
 * `strategy` (`'frame-local'`, `'lookahead'` default, `'sequence'`), `window` (samples, for lookahead), `minDwell` (seconds), `hysteresis` (cost a switch must save),
 * `weights` (`displacement`, `sideSwitch`, `smooth`, `speed`, `dwell`), `limits` (`speed` in units per second, `acceleration` in units per second squared),
 * `maxCandidates` per sample, `budget` (`{ solves, ms }`), `signal`.
 * A sample with `cut: true` starts a new shot: no continuity is carried across it. A sample no candidate can satisfy is `infeasible`: the previous placement is held
 * (unless `holdOnInfeasible` is false) and continuity restarts after it. Speed is a soft cost; acceleration is reported, not enforced.
 * @example const plan=planLabelMotion({frame,samples,strategy:'lookahead',window:8,minDwell:.5});
 */
export const planLabelMotion=raw=>{
 const t0=performance.now();
 let o;
 try{o=prepare(raw);}catch(error){return caught(error);}
 const {samples,strategy,weights:w,limits}=o,n=samples.length;
 const heapUsed=()=>globalThis.process?.memoryUsage?.().heapUsed??0,heap0=heapUsed();
 let solves=0,exhausted=false,cancelled=false;
 const budgetLeft=()=>(!o.budget?.solves||solves<o.budget.solves)&&(!o.budget?.ms||performance.now()-t0<o.budget.ms);
 const solveWith=(sample,sides,ids)=>{
  const placer=createLabelPlacer({frame:o.frame,safe:o.safe,space:o.space??DEFAULT_SPACE,gap:o.gap,offset:o.offset,obstacles:sample.obstacles??[],leaders:false,
   labels:sample.labels.map((l,i)=>({...l,side:sides[i]}))});
  solves++;
  const r=placer.place();
  return r.ok?{ok:true,rects:r.rects,movement:r.score.movement??0,ids}:{ok:false,failure:r};
 };
 // --- candidates per sample -------------------------------------------------
 const cands=[];let truncatedSamples=0;
 try{
  for(const [i,s] of samples.entries()){
   if(o.signal?.aborted){cancelled=true;break;}
   const ids=s.labels.map(l=>l.id);
   if(!ids.length){cands.push({list:[],ids,empty:true});continue;}
   const lists=s.labels.map(l=>l.side?[l.side]:o.sides);
   // enumerate assignments with per-label side lists, in the order given (deterministic)
   const out=[];let total=1;for(const l of lists)total*=l.length;
   const pick=[];
   const walk=k=>{if(out.length>=o.maxCandidates)return;if(k===lists.length){out.push([...pick]);return;}for(const side of lists[k]){pick[k]=side;walk(k+1);if(out.length>=o.maxCandidates)return;}};
   walk(0);
   if(total>out.length)truncatedSamples++;
   const list=[];
   for(const sides of out){
    if(!budgetLeft()){exhausted=true;break;}
    const r=solveWith(s,sides,ids);
    if(r.ok){
     const sideOf=Object.fromEntries(ids.map((id,k)=>[id,sides[k]]));
     list.push({sides:sideOf,key:ids.map((id,k)=>`${id}:${sides[k]}`).join('|'),rects:r.rects,centers:Object.fromEntries(ids.map(id=>[id,center(r.rects[id])])),cost:w.displacement*r.movement});
    }
   }
   cands.push({list,ids,index:i,partial:exhausted});
   if(exhausted){for(let k=i+1;k<n;k++)cands.push({list:[],ids:samples[k].labels.map(l=>l.id),skipped:true});break;}
  }
 }catch(error){return caught(error);}
 if(cancelled)return {...failure('cancelled','Planning was cancelled',{done:cands.length}),partial:{samples:cands.length}};
 const dtOf=j=>j>0?samples[j].time-samples[j-1].time:0;
 const trans=(prev,c,dt,since)=>{
  let cost=0,switches=0;
  for(const id of Object.keys(c.sides)){
   if(prev.sides[id]===undefined)continue;
   if(prev.sides[id]!==c.sides[id])switches++;
   const d=dist(prev.centers[id],c.centers[id]);
   cost+=w.smooth*d*d;
   if(limits.speed&&dt>0){const v=d/dt;if(v>limits.speed)cost+=w.speed*(v-limits.speed)**2;}
  }
  cost+=w.sideSwitch*switches;
  if(switches&&o.minDwell>0&&since<o.minDwell)cost+=w.dwell*(o.minDwell-since)/o.minDwell;
  return {cost,switches};
 };
 const breaks=j=>samples[j].cut===true||j===0||cands[j-1].list.length===0||cands[j].list.length===0;
 // --- choosing ----------------------------------------------------------------
 const chosen=new Array(n).fill(null);
 const viterbi=(from,to,start)=>{
  // layers of nodes keyed by candidate index and whether the dwell is still running
  const layers=[];
  for(let j=from;j<=to;j++){
   const layer=new Map();
   cands[j].list.forEach((c,ci)=>{
    if(j===from){
     if(!start){layer.set(`${ci}|0`,{ci,cost:c.cost,since:Infinity,back:null});return;}
     const tr=trans(start.cand,c,samples[j].time-start.time,start.since);
     const since=tr.switches?0:start.since+(samples[j].time-start.time);
     layer.set(`${ci}|${since<o.minDwell?1:0}`,{ci,cost:c.cost+tr.cost,since,back:null});
     return;
    }
    for(const node of layers[j-from-1].values()){
     const dt=dtOf(j),tr=trans(cands[j-1].list[node.ci],c,dt,node.since);
     const since=tr.switches?0:node.since+dt,cost=node.cost+c.cost+tr.cost,key=`${ci}|${since<o.minDwell?1:0}`,cur=layer.get(key);
     if(!cur||cost<cur.cost-1e-12)layer.set(key,{ci,cost,since,back:node});
    }
   });
   layers.push(layer);
  }
  return layers;
 };
 const pathOf=(layers,from)=>{
  let best=null;
  for(const node of layers.at(-1).values())if(!best||node.cost<best.cost-1e-12||(Math.abs(node.cost-best.cost)<=1e-12&&node.ci<best.ci))best=node;
  const out=[];for(let node=best;node;node=node.back)out.push(node.ci);
  return out.reverse().map((ci,k)=>({j:from+k,ci}));
 };
 const runOf=j=>{let e=j;while(e+1<n&&!breaks(e+1))e++;return e;};
 let stateful=null;
 const commit=(j,ci,prevKept)=>{
  chosen[j]=ci;
  const cand=cands[j].list[ci];
  if(prevKept&&!breaks(j)){const dt=dtOf(j);const tr=trans(prevKept.cand,cand,dt,prevKept.since);stateful={cand,time:samples[j].time,since:tr.switches?0:prevKept.since+dt};}
  else stateful={cand,time:samples[j].time,since:Infinity};
 };
 if(strategy==='sequence'){
  let j=0;
  while(j<n){
   if(!cands[j].list.length){j++;continue;}
   const end=runOf(j),layers=viterbi(j,end,null);
   for(const {j:jj,ci} of pathOf(layers,j))chosen[jj]=ci;
   j=end+1;
  }
 }else{
  for(let j=0;j<n;j++){
   if(!cands[j].list.length){stateful=null;continue;}
   const prev=breaks(j)?null:stateful;
   if(strategy==='lookahead'){
    const end=Math.min(j+o.window-1,runOf(j)),layers=viterbi(j,end,prev);
    const first=pathOf(layers,j)[0];
    commit(j,first.ci,prev);
   }else{
    const list=cands[j].list;
    let best=-1,bestCost=Infinity,stay=-1,stayCost=Infinity;
    list.forEach((c,ci)=>{
     const cost=c.cost+(prev?trans(prev.cand,c,samples[j].time-prev.time,prev.since).cost:0);
     if(cost<bestCost-1e-12){best=ci;bestCost=cost;}
     if(prev&&c.key===prev.cand.key){stay=ci;stayCost=cost;}
    });
    commit(j,stay>=0&&stayCost-bestCost<=o.hysteresis+1e-12?stay:best,prev);
   }
  }
 }
 // --- assemble -------------------------------------------------------------------
 const out=[];let prevRects=null;
 for(let j=0;j<n;j++){
  const s=samples[j],c=chosen[j]!==null?cands[j].list[chosen[j]]:null;
  if(c){out.push({time:s.time,status:samples[j].cut===true&&j>0?'cut':'placed',cut:samples[j].cut===true||undefined,placements:s.labels.map(l=>({id:l.id,rect:copy(c.rects[l.id]),side:c.sides[l.id]})),...(cands[j].partial?{partial:true}:{})});prevRects=out.at(-1);}
  else{
   const held=o.holdOnInfeasible&&prevRects?s.labels.filter(l=>prevRects.placements.some(p=>p.id===l.id)).map(l=>({id:l.id,rect:copy(prevRects.placements.find(p=>p.id===l.id).rect),side:prevRects.placements.find(p=>p.id===l.id).side,held:true})):[];
   out.push({time:s.time,status:cands[j].skipped?'skipped':cands[j].empty?'empty':'infeasible',placements:held,...(cands[j].skipped?{reason:'budget-exhausted'}:cands[j].empty?{}:{reason:'infeasible',message:'No readable placement exists at this sample'})});
  }
 }
 let objective=0;
 for(let j=0,since=Infinity,prevC=null;j<n;j++){
  if(chosen[j]===null){prevC=null;since=Infinity;continue;}
  const c=cands[j].list[chosen[j]];objective+=c.cost;
  if(prevC&&!breaks(j)){const dt=dtOf(j),tr=trans(prevC,c,dt,since);objective+=tr.cost;since=tr.switches?0:since+dt;}else since=Infinity;
  prevC=c;
 }
 const metrics=measureMotion(out,{limits,obstaclesOf:j=>samples[j].obstacles??[]});
 const runtime=performance.now()-t0;
 return {ok:true,strategy,samples:out,metrics:{...metrics,objective,runtimeMs:runtime,solves,candidates:cands.reduce((a,c)=>a+c.list.length,0),heapDelta:heapUsed()-heap0,truncatedSamples},
  ...(exhausted?{degraded:true,fallback:{reason:'budget-exhausted',after:out.findIndex(s=>s.status==='skipped'||s.partial),note:'The budget ran out: later samples hold the last placement. Raise budget or lower maxCandidates'}}:{}),
  infeasible:out.map((s,i)=>s.status==='infeasible'?i:-1).filter(i=>i>=0)};
};

const overlaps=(a,b,g=0)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>g+1e-9&&Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>g+1e-9;
/** Displacement, jitter, side switches, overlap duration and limit violations of placed samples (`[{ time, placements: [{ id, rect, side }] }]`).
 * Jitter counts direction reversals of a label: a step back against the previous step that undoes at least half of it (a smaller wobble is not counted); overlap duration sums the intervals that start at an overlapping sample.
 * @example measureMotion(plan.samples,{limits:{speed:6}})
 */
export const measureMotion=(samples,{limits={},obstaclesOf=()=>[]}={})=>{
 let displacement=0,reversals=0,sideSwitches=0,overlapDuration=0,accelSq=0,accelN=0;
 const speedExceeded=[],accelExceeded=[],prev=new Map(),prev2=new Map();
 const perLabel={};
 for(const [j,s] of samples.entries()){
  const dt=j?s.time-samples[j-1].time:0;
  for(const p of s.placements){
   const c=center(p.rect),before=prev.get(p.id),b2=prev2.get(p.id);
   perLabel[p.id]??={displacement:0,sideSwitches:0,reversals:0};
   if(before&&!s.cut&&s.status!=='infeasible'){
    const d=dist(before.c,c);displacement+=d;perLabel[p.id].displacement+=d;
    if(before.side&&p.side&&before.side!==p.side){sideSwitches++;perLabel[p.id].sideSwitches++;}
    if(dt>0&&limits.speed&&d/dt>limits.speed+1e-9)speedExceeded.push({id:p.id,time:s.time,speed:d/dt});
    if(b2){
     const v1={x:before.c.x-b2.c.x,y:before.c.y-b2.c.y},v2={x:c.x-before.c.x,y:c.y-before.c.y};
     const dot=v1.x*v2.x+v1.y*v2.y;
     if(dot<0&&Math.hypot(v1.x,v1.y)>1e-6&&Math.hypot(v2.x,v2.y)>=.5*Math.hypot(v1.x,v1.y)-1e-9){reversals++;perLabel[p.id].reversals++;}
     const dt0=before.t-b2.t;
     if(dt>0&&dt0>0){
      const a=Math.hypot(v2.x/dt-v1.x/dt0,v2.y/dt-v1.y/dt0)/((dt+dt0)/2);
      accelSq+=a*a;accelN++;
      if(limits.acceleration&&a>limits.acceleration+1e-9)accelExceeded.push({id:p.id,time:s.time,acceleration:a});
     }
    }
   }
   if(before)prev2.set(p.id,before);
   prev.set(p.id,{c,t:s.time,side:p.side});
  }
  for(const id of [...prev.keys()])if(!s.placements.some(p=>p.id===id)){prev.delete(id);prev2.delete(id);}
  if(s.cut){for(const id of [...prev2.keys()])prev2.delete(id);}
  if(j+1<samples.length){
   const rects=s.placements.map(p=>p.rect),obs=obstaclesOf(j).map(o=>o.rect);
   let hit=false;
   for(let a=0;a<rects.length&&!hit;a++){for(let b=a+1;b<rects.length&&!hit;b++)hit=overlaps(rects[a],rects[b]);for(const o of obs)if(!hit)hit=overlaps(rects[a],o);}
   if(hit)overlapDuration+=samples[j+1].time-s.time;
  }
 }
 return {displacement,jitter:reversals,reversals,sideSwitches,overlapDuration,accelerationRms:accelN?Math.sqrt(accelSq/accelN):0,perLabel,
  limits:{speedExceeded,accelerationExceeded:accelExceeded,speed:limits.speed??null,acceleration:limits.acceleration??null}};
};

const lerp=(a,b,s)=>a+(b-a)*s;
const lerpRect=(a,b,s)=>({x:lerp(a.x,b.x,s),y:lerp(a.y,b.y,s),width:lerp(a.width,b.width,s),height:lerp(a.height,b.height,s)});
const TIME_EPS=1e-9;
const gapOf=(a,b)=>Math.max(a.x-(b.x+b.width),b.x-(a.x+a.width),a.y-(b.y+b.height),b.y-(a.y+a.height));
// A path is keyframes `{ time, rect, gap?, cut? }`. It exists from its first to its last keyframe. A keyframe with `gap` starts a new run: the object is absent
// between the previous keyframe and this one. A keyframe with `cut` is a jump: the previous rectangle holds until this time, then the new one applies. Nothing
// is ever interpolated across either, and a plain `rect` obstacle exists at all times.
const asPath=(item,at)=>{
 if(item.path===undefined&&item.rect){if(!isRectLike(item.rect))bad('invalid-input',`${at} needs a finite rectangle`);return {static:true,keys:[{time:-Infinity,rect:item.rect}]};}
 const keys=item.path;
 if(!Array.isArray(keys)||!keys.length)bad('invalid-input',`${at} needs a rectangle or a path`);
 keys.forEach((k,i)=>{
  if(!k||!finite(k.time)||!isRectLike(k.rect))bad('invalid-input',`${at}: keyframe ${i} needs a finite time and rectangle`,{index:i});
  if(i&&k.time<keys[i-1].time)bad('invalid-input',`${at}: keyframe ${i} goes back in time`,{index:i});
 });
 return {static:false,keys};
};
const isRectLike=r=>r&&typeof r==='object'&&['x','y','width','height'].every(k=>finite(r[k]));
/** The rectangle of a path at `t`, or null while the object does not exist. */
const rectAt=(p,t)=>{
 if(p.static)return p.keys[0].rect;
 const k=p.keys;
 if(t<k[0].time-TIME_EPS||t>k.at(-1).time+TIME_EPS)return null;
 let i=0;while(i+1<k.length&&k[i+1].time<=t+TIME_EPS)i++;
 if(Math.abs(k[i].time-t)<=TIME_EPS||i+1>=k.length)return k[i].rect;
 const n=k[i+1];
 if(n.gap)return null;
 if(n.cut)return k[i].rect;
 return lerpRect(k[i].rect,n.rect,(t-k[i].time)/(n.time-k[i].time));
};
/** The start and end rectangles of a path over one segment `[ta, tb]` lying between consecutive keyframe times, or null if the object does not exist across all of it. */
const segmentOf=(p,ta,tb)=>{
 if(p.static)return [p.keys[0].rect,p.keys[0].rect];
 const k=p.keys,mid=(ta+tb)/2;
 if(mid<k[0].time||mid>k.at(-1).time)return null;
 let i=0;while(i+1<k.length&&k[i+1].time<mid)i++;
 const n=k[i+1];
 if(!n||n.gap)return null;
 if(n.cut)return [k[i].rect,k[i].rect];
 const w=(t)=>(t-k[i].time)/(n.time-k[i].time);
 return [lerpRect(k[i].rect,n.rect,w(ta)),lerpRect(k[i].rect,n.rect,w(tb))];
};

/** Check the paths between samples against obstacles and each other, only while the objects exist.
 * `paths` is `{ id: [{ time, rect, gap?, cut? }] }` (keyframes the renderer moves between; `gap` starts a new run after the object was absent, `cut` is a jump that holds
 * the previous rectangle until its time), `obstacles` is `[{ id, rect }]` (always present) or `[{ id, path }]` (present from its first to its last keyframe), `clearance` the required
 * separation, `frameRates` the rates to sample at (default 15, 30, 60). An object is judged only at times it exists: not before its first keyframe, not after its last, not inside a gap,
 * and never along a segment that ends in a gap or a cut.
 * Two kinds of evidence, kept apart: `sampled` lists what a renderer drawing frames at each rate would see (evidence, never proof: a fast crossing between frames is missed),
 * and `continuous` is an exact test of every straight segment between keyframes, valid only if the renderer interpolates linearly between them (`assumes`).
 * @example checkClearance({paths:{L:[{time:0,rect:a},{time:1,rect:b}]},obstacles:[{id:'wall',rect}],clearance:.05})
 */
export const checkClearance=(options={})=>{
 try{
  const {paths,obstacles=[],clearance=0,frameRates=[15,30,60]}=options;
  if(!paths||typeof paths!=='object'||!Object.keys(paths).length)bad('invalid-input','paths needs at least one moving item');
  if(!finite(clearance)||clearance<0)bad('invalid-input','clearance must be zero or more');
  const moving=Object.entries(paths).map(([id,path])=>({id,...asPath({path},id)}));
  const others=obstacles.map((o,i)=>({id:o.id??`obstacle:${i}`,...asPath(o,o.id??`obstacle:${i}`)}));
  const pairs=[];
  for(let i=0;i<moving.length;i++){for(let j=i+1;j<moving.length;j++)pairs.push([moving[i],moving[j]]);for(const o of others)pairs.push([moving[i],o]);}
  const finiteTimes=moving.flatMap(m=>m.keys.map(k=>k.time)).filter(Number.isFinite);
  const start=Math.min(...finiteTimes),end=Math.max(...finiteTimes);
  const continuous=[];
  for(const [a,b] of pairs){
   const times=[...new Set([...a.keys,...b.keys].map(k=>k.time).filter(t=>Number.isFinite(t)&&t>=start&&t<=end))].sort((x,y)=>x-y);
   for(let k=0;k+1<times.length;k++){
    const ta=times[k],tb=times[k+1],sa=segmentOf(a,ta,tb),sb=segmentOf(b,ta,tb);
    if(!sa||!sb)continue;
    const [A0,A1]=sa,[B0,B1]=sb;
    // gap < clearance  iff  all four separations are below it; each is linear in the segment's progress s
    const fs=[[A0.x-(B0.x+B0.width),A1.x-(B1.x+B1.width)],[B0.x-(A0.x+A0.width),B1.x-(A1.x+A1.width)],[A0.y-(B0.y+B0.height),A1.y-(B1.y+B1.height)],[B0.y-(A0.y+A0.height),B1.y-(A1.y+A1.height)]];
    let lo=0,hi=1,ok=true;
    for(const [f0,f1] of fs){
     const slope=f1-f0;
     if(Math.abs(slope)<1e-12){if(!(f0<clearance-1e-9))ok=false;}
     else{const s=(clearance-f0)/slope;if(slope>0)hi=Math.min(hi,s);else lo=Math.max(lo,s);}
    }
    if(ok&&hi-lo>1e-9)continuous.push({a:a.id,b:b.id,from:lerp(ta,tb,lo),to:lerp(ta,tb,hi)});
   }
  }
  const sampled=frameRates.map(fps=>{
   const collisions=[];let minGap=Infinity;let samples=0;
   for(let k=0;start+k/fps<=end+1e-9;k++){
    const t=start+k/fps;samples++;
    for(const [a,b] of pairs){
     const ra=rectAt(a,t),rb=rectAt(b,t);
     if(!ra||!rb)continue;
     const g=gapOf(ra,rb);minGap=Math.min(minGap,g);if(g<clearance-1e-9)collisions.push({a:a.id,b:b.id,time:t});
    }
   }
   return {fps,samples,minGap:Number.isFinite(minGap)?minGap:null,collisions,seen:collisions.length>0};
  });
  const hits=continuous.length>0;
  return {ok:!hits&&!sampled.some(s=>s.seen),
   continuous:{assumes:'linear-between-keyframes',collisions:continuous,clear:!hits,proof:'The exact test covers every straight segment between keyframes while both objects exist. It says nothing about motion the renderer does not make linearly.'},
   sampled,
   proof:hits?'collision':'clear-if-linear',
   note:'Sampling at a frame rate is evidence, not proof: anything shorter than one frame can be missed. Only the continuous result is a guarantee, and only under its stated assumption.'};
 }catch(error){return caught(error);}
};

/** The label paths of a plan as `{ id: [{ time, rect, gap?, cut? }] }`, ready for `checkClearance`. Held and skipped samples are included as placed. A label that is missing from
 * some samples and returns gets `gap: true` on its first keyframe back (it did not exist in between); a label present on both sides of a `cut` sample gets `cut: true` there.
 * @example checkClearance({paths:motionPaths(plan),obstacles})
 */
export const motionPaths=plan=>{
 const out={},seen=new Map();
 (plan?.samples??[]).forEach((s,j)=>{
  for(const p of s.placements){
   const path=(out[p.id]??=[]),key={time:s.time,rect:copy(p.rect)};
   if(path.length){if(seen.get(p.id)!==j-1)key.gap=true;else if(s.cut===true||s.status==='cut')key.cut=true;}
   path.push(key);seen.set(p.id,j);
  }
 });
 return out;
};
