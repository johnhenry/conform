// Bake accepted placements and restore procedural bindings (constrain#39).
//
// A bake is plain, versioned data: placement tracks keyed by stable object ids and explicit times, plus what the placements depend on (coordinate space,
// source fingerprint, fonts, camera, solver settings). Replaying one needs no solver: lookups are random access, reversible and idempotent (absolute
// writes, never deltas). The original authoring is stored in its own field and only that field can restore a procedural binding: an inverse is never
// guessed from samples, and when there is no authoring the answer is `inverse-impossible`.
//
// Existence: a track exists from its first to its last sample. An object missing from a sample between two samples that have it is GONE in between (a `gaps` entry on
// the track: the key at that index starts a new run), and a sample marked `cut` is a jump (a `cuts` entry: the previous rectangle holds until that time, then the new one
// applies). Nothing is interpolated across a gap or a cut, and an object that does not exist at a time is omitted from that time's rectangles (`absent` lists it).
import {failure,caught,categoryOf,DEFAULT_SPACE} from './ecmanim-scene.mjs';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const isRect=r=>r&&typeof r==='object'&&['x','y','width','height'].every(k=>finite(r[k]));
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
export const BAKE_KIND='constrain.placement-bake';
export const BAKE_VERSION=1;
const EPS=1e-9;
const stable=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(key=>[key,x[key]])):x);
const lerp=(a,b,s)=>a+(b-a)*s;

const reduceRun=(times,rects,tolerance)=>{
 // greedy Douglas-Peucker on (x, y, width, height) against linear interpolation in time
 const keep=new Set([0,times.length-1]);
 const walk=(lo,hi)=>{
  let worst=-1,at=-1;
  for(let i=lo+1;i<hi;i++){
   const s=(times[i]-times[lo])/(times[hi]-times[lo]);
   let d=0;for(let k=0;k<4;k++)d=Math.max(d,Math.abs(lerp(rects[lo][k],rects[hi][k],s)-rects[i][k]));
   if(d>worst){worst=d;at=i;}
  }
  if(worst>tolerance){keep.add(at);walk(lo,at);walk(at,hi);}
 };
 if(times.length>2)walk(0,times.length-1);
 return [...keep].sort((a,b)=>a-b);
};

// Assemble a track from per-sample values and the kind of break (null, 'gap' or 'cut') before each one. In keyframe mode each run between breaks is reduced on its own, so a
// break is never smoothed away and linear interpolation never spans one.
const buildTrack=(times,rects,breaks,tolerance)=>{
 const keep=[];
 if(tolerance===null)times.forEach((_,i)=>keep.push(i));
 else{
  let from=0;
  for(let i=1;i<=times.length;i++){
   if(i===times.length||breaks[i]){
    const run=times.slice(from,i),rr=rects.slice(from,i);
    for(const k of reduceRun(run,rr,tolerance))keep.push(from+k);
    from=i;
   }
  }
 }
 const track={times:keep.map(i=>times[i]),rects:keep.map(i=>rects[i])};
 const gaps=[],cuts=[];
 keep.forEach((src,k)=>{if(breaks[src]==='gap')gaps.push(k);else if(breaks[src]==='cut')cuts.push(k);});
 if(gaps.length)track.gaps=gaps;
 if(cuts.length)track.cuts=cuts;
 return track;
};

/** Bake placements into versioned data.
 * Options: `samples` (`[{ time, rects: { id: Rect }, cut? }]`) or `times` with `solveAt(t)` (returning `{ id: Rect }` or `{ ok, rects }`) and optional `cuts` (times that are cuts), `space`,
 * `source: { fingerprint, fonts?, camera? }`, `solver: { fingerprint, settings? }`, `mode` (`'frames'` keeps every sample, `'keyframes'` keeps the ones linear
 * interpolation needs, within `tolerance`), `authoring` (plain JSON kept apart for restore), `previous` (the last good bake: returned as `retained` on failure) and `signal`.
 * A failed or cancelled bake returns a rejection and never a partial bake.
 * @example const baked=bakePlacements({times:[0,.5,1],solveAt:t=>plan(t),source:{fingerprint:'scene-v3'},solver:{fingerprint:'labels'},mode:'keyframes'});
 */
export const bakePlacements=(options={})=>{
 const retained=options.previous?{retained:options.previous}:{};
 try{
  const {source,solver,mode='frames',tolerance=1e-6,space=DEFAULT_SPACE,authoring,signal,cuts=[]}=options;
  if(!Array.isArray(cuts)||cuts.some(t=>!finite(t)))bad('invalid-input','cuts is a list of finite times');
  if(!source||typeof source.fingerprint!=='string'||!source.fingerprint)bad('invalid-input','source.fingerprint is required: it is how a bake notices its inputs changed');
  if(!solver||typeof solver.fingerprint!=='string'||!solver.fingerprint)bad('invalid-input','solver.fingerprint is required');
  if(!['frames','keyframes'].includes(mode))bad('invalid-input','mode accepts frames or keyframes');
  if(!finite(tolerance)||tolerance<0)bad('invalid-input','tolerance must be zero or more');
  let samples=options.samples;
  if(!samples){
   if(!Array.isArray(options.times)||typeof options.solveAt!=='function')bad('invalid-input','Give samples, or times with solveAt');
   samples=[];
   for(const t of options.times){
    if(signal?.aborted)return {...failure('cancelled','Baking was cancelled; the last good bake is kept',{done:samples.length}),...retained};
    let r;try{r=options.solveAt(t);}catch(error){return {...failure('bake-failed',`solveAt threw at t=${t}: ${error?.message??error}`,{time:t,done:samples.length}),...retained};}
    if(r&&r.ok===false)return {...failure('bake-failed',`The solver failed at t=${t}: ${r.message??r.reason}`,{time:t,cause:{reason:r.reason,category:r.category},done:samples.length}),...retained};
    samples.push({time:t,rects:r?.rects??r,...(r?.cut===true?{cut:true}:{})});
   }
  }
  if(!Array.isArray(samples)||!samples.length)bad('invalid-input','A bake needs at least one sample');
  const ids=[];
  let last=-Infinity;
  for(const [i,s] of samples.entries()){
   if(!finite(s.time))bad('invalid-input',`samples[${i}].time must be finite`);
   if(s.time<last)bad('invalid-input',`samples[${i}] goes back in time`,{index:i});
   if(s.time===last&&i&&stable(s.rects)!==stable(samples[i-1].rects))bad('invalid-input',`samples[${i}] repeats a time with different rectangles`,{index:i});
   last=s.time;
   if(!s.rects||typeof s.rects!=='object')bad('invalid-input',`samples[${i}].rects must be an object`);
   for(const [id,r] of Object.entries(s.rects)){if(!isRect(r))bad('invalid-input',`samples[${i}].rects.${id} is not a finite rectangle`,{ids:[id]});if(!ids.includes(id))ids.push(id);}
  }
  const cutAt=new Set(cuts);
  const tracks={};
  for(const id of ids.sort()){
   const times=[],rects=[],breaks=[];let lastJ;
   samples.forEach((s,j)=>{
    if(!s.rects[id])return;
    if(!times.length||s.time>times.at(-1)){
     times.push(s.time);rects.push([s.rects[id].x,s.rects[id].y,s.rects[id].width,s.rects[id].height]);
     breaks.push(lastJ===undefined?null:lastJ!==j-1?'gap':s.cut===true||cutAt.has(s.time)?'cut':null);
    }
    lastJ=j;
   });
   tracks[id]=buildTrack(times,rects,breaks,mode==='keyframes'?tolerance:null);
  }
  return {ok:true,bake:{kind:BAKE_KIND,version:BAKE_VERSION,space:clone(space),source:{fingerprint:source.fingerprint,...(source.fonts!==undefined?{fonts:clone(source.fonts)}:{}),...(source.camera!==undefined?{camera:clone(source.camera)}:{})},
   solver:{fingerprint:solver.fingerprint,...(solver.settings!==undefined?{settings:clone(solver.settings)}:{})},mode,interpolation:options.interpolation==='step'?'step':'linear',
   ...(mode==='keyframes'?{tolerance}:{}),request:{times:samples.map(s=>s.time)},ids,tracks,...(authoring!==undefined?{authoring:clone(authoring)}:{})}};
 }catch(error){return {...caught(error),...retained};}
};

/** Validate untrusted bake data without changing it. Reasons follow the snapshot conventions: `malformed` (with a `path`), `unknown-kind`, `unsupported-version`, `future-version`.
 * @example const checked=checkBake(JSON.parse(text)); if(!checked.ok) console.log(checked.reason, checked.detail.path);
 */
export const checkBake=input=>{
 const no=(reason,path,message)=>failure(reason,message??`${path}: not a valid bake`,{path});
 try{
  if(!input||typeof input!=='object'||Array.isArray(input))return no('malformed','bake','A bake is an object');
  if(input.kind!==BAKE_KIND)return no('unknown-kind','bake.kind',`kind must be ${BAKE_KIND}`);
  if(!Number.isInteger(input.version)||input.version<1)return no('unsupported-version','bake.version','Unsupported bake version');
  if(input.version>BAKE_VERSION)return no('future-version','bake.version','This bake was saved by a newer release; it is never downgraded');
  if(!input.space||typeof input.space!=='object')return no('malformed','bake.space');
  if(typeof input.source?.fingerprint!=='string')return no('malformed','bake.source.fingerprint');
  if(typeof input.solver?.fingerprint!=='string')return no('malformed','bake.solver.fingerprint');
  if(!['frames','keyframes'].includes(input.mode))return no('malformed','bake.mode');
  if(!Array.isArray(input.ids)||!input.tracks||typeof input.tracks!=='object')return no('malformed','bake.tracks');
  for(const id of input.ids){
   const t=input.tracks[id];
   if(!t||!Array.isArray(t.times)||!Array.isArray(t.rects)||t.times.length!==t.rects.length||!t.times.length)return no('malformed',`bake.tracks.${id}`);
   for(let i=0;i<t.times.length;i++){
    if(!finite(t.times[i])||(i&&t.times[i]<=t.times[i-1]))return no('malformed',`bake.tracks.${id}.times[${i}]`,'times are finite and strictly increasing');
    if(!Array.isArray(t.rects[i])||t.rects[i].length!==4||!t.rects[i].every(finite))return no('malformed',`bake.tracks.${id}.rects[${i}]`);
   }
   for(const key of ['gaps','cuts']){
    const list=t[key];
    if(list===undefined)continue;
    if(!Array.isArray(list)||list.some((v,i)=>!Number.isInteger(v)||v<1||v>=t.times.length||(i&&v<=list[i-1])))return no('malformed',`bake.tracks.${id}.${key}`,`${key} are increasing indexes of keys after the first`);
   }
   if((t.gaps??[]).some(v=>(t.cuts??[]).includes(v)))return no('malformed',`bake.tracks.${id}.cuts`,'a key is a gap or a cut, not both');
  }
  return {ok:true,bake:input};
 }catch(error){return caught(error);}
};
/** Bring a bake to the current version. Version 1 is the only version, so this validates and returns it; older data would be migrated here, newer data is refused. */
export const migrateBake=input=>checkBake(input);

const rectOf=a=>({x:a[0],y:a[1],width:a[2],height:a[3]});
// The rectangle of a prepared track at `t`, or null where the object does not exist: before its first or after its last sample, or in a gap.
const at=(track,t,interpolation)=>{
 const {times,rects}=track,n=times.length;
 if(t<times[0]||t>times[n-1])return null;
 let lo=0,hi=n-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(times[mid]<=t)lo=mid;else hi=mid;}
 if(times[hi]===t)return rectOf(rects[hi]);
 if(times[lo]===t)return rectOf(rects[lo]);
 if(track.gaps.has(hi))return null;
 if(track.cuts.has(hi)||interpolation==='step')return rectOf(rects[lo]);
 const s=(t-times[lo])/(times[hi]-times[lo]);
 return {x:lerp(rects[lo][0],rects[hi][0],s),y:lerp(rects[lo][1],rects[hi][1],s),width:lerp(rects[lo][2],rects[hi][2],s),height:lerp(rects[lo][3],rects[hi][3],s)};
};

/** Replay a bake without a solver: random access in any order, reverse, pause and frame stepping.
 * `inputs` (`{ source, fonts, camera, solver, space }`, the same shape the bake recorded) makes every read check that nothing it depends on changed:
 * a stale bake answers `stale-bake` with the names of what changed instead of old geometry.
 * @example const track=createBakedTrack(bake,{inputs:{source:{fingerprint:'scene-v3'}}}); track.at(1.25);
 */
export const createBakedTrack=(bakeInput,{inputs}={})=>{
 const checked=checkBake(bakeInput);
 if(!checked.ok)bad(checked.reason,checked.message,checked.detail);
 const bake=checked.bake;
 let invalid=null,position=0,paused=false,lastApplied=new Map();
 const frames=[...new Set(bake.ids.flatMap(id=>bake.tracks[id].times))].sort((a,b)=>a-b);
 const prepared=Object.fromEntries(bake.ids.map(id=>{const t=bake.tracks[id];return [id,{times:t.times,rects:t.rects,gaps:new Set(t.gaps??[]),cuts:new Set(t.cuts??[])}];}));
 const changed=cur=>{
  const out=[];
  if(cur.source?.fingerprint!==undefined&&cur.source.fingerprint!==bake.source.fingerprint)out.push('source');
  if('fonts' in (cur.source??{})&&stable(cur.source.fonts)!==stable(bake.source.fonts))out.push('fonts');
  if('camera' in (cur.source??{})&&stable(cur.source.camera)!==stable(bake.source.camera))out.push('camera');
  if(cur.solver?.fingerprint!==undefined&&cur.solver.fingerprint!==bake.solver.fingerprint)out.push('solver');
  if('settings' in (cur.solver??{})&&stable(cur.solver.settings)!==stable(bake.solver.settings))out.push('solver-settings');
  if(cur.space&&stable(cur.space)!==stable(bake.space))out.push('space');
  return out;
 };
 const stale=()=>{
  if(invalid)return failure('stale-bake',`The bake was invalidated: ${invalid}`,{changed:['manual'],reason:invalid});
  const c=inputs?changed(inputs):[];
  return c.length?failure('stale-bake',`The bake no longer matches its inputs: ${c.join(', ')} changed`,{changed:c}):null;
 };
 const rectsAt=(t,ids)=>{
  const out={},absent=[];
  for(const id of ids??bake.ids){const track=prepared[id];if(!track)continue;const r=at(track,t,bake.interpolation);if(r)out[id]=r;else absent.push(id);}
  return {ok:true,time:t,rects:out,...(absent.length?{absent}:{})};
 };
 const api={
  bake,frames,
  get ids(){return [...bake.ids];},
  get start(){return frames[0];},get end(){return frames.at(-1);},
  get position(){return position;},get paused(){return paused;},
  get stale(){return !!stale();},
  /** Check the inputs now (or against new ones). */
  validate:current=>{if(invalid)return stale();const c=changed(current??inputs??{});return c.length?failure('stale-bake',`The bake no longer matches its inputs: ${c.join(', ')} changed`,{changed:c}):{ok:true};},
  /** Mark the bake stale by hand (an input you cannot fingerprint changed). Reads fail until `revalidate`. */
  invalidate:reason=>{invalid=String(reason??'invalidated');return {ok:true};},
  revalidate:()=>{invalid=null;return {ok:true};},
  /** Rectangles at any time, in any order. Linear (or step) between kept samples, never across a gap or a cut (a cut holds the previous rectangle until its time). An object that does not exist at `t` (before its first sample, after its last, or in a gap) is left out of `rects` and named in `absent`. */
  at:(t,ids)=>{const s=stale();if(s)return s;if(!finite(t))return failure('invalid-input','t must be finite');return rectsAt(t,ids);},
  /** The i-th distinct sample time across all tracks. */
  frame:i=>{const s=stale();if(s)return s;if(!Number.isInteger(i)||i<0||i>=frames.length)return failure('unknown-target',`No frame ${i}; there are ${frames.length}`,{index:i});position=frames[i];return rectsAt(frames[i]);},
  /** Step the cursor by whole frames (negative goes back). A paused track does not move. */
  step:(n=1)=>{
   const s=stale();if(s)return s;
   if(paused)return {ok:true,outcome:'unchanged',...rectsAt(position)};
   if(!Number.isInteger(n))return failure('invalid-input','n must be a whole number of frames');
   // on a frame, move n frames; between frames, the first step in either direction lands on the neighbouring frame in that direction
   const on=frames.findIndex(f=>Math.abs(f-position)<=EPS);
   let i;
   if(on>=0)i=on+n;
   else{const above=frames.findIndex(f=>f>position);const upper=above<0?frames.length:above;i=n>0?upper+n-1:upper-1+n+1;}
   i=Math.min(frames.length-1,Math.max(0,i));position=frames[i];return rectsAt(position);
  },
  seek:t=>{const r=api.at(t);if(r.ok)position=t;return r;},
  pause:()=>{paused=true;return {ok:true};},resume:()=>{paused=false;return {ok:true};},
  /** Advance the cursor by `dt` seconds of playback (negative plays backward). A paused track stays where it is. */
  play:dt=>{const s=stale();if(s)return s;if(!finite(dt))return failure('invalid-input','dt must be finite');if(paused)return {ok:true,outcome:'unchanged',...rectsAt(position)};position=Math.min(api.end,Math.max(api.start,position+dt));return rectsAt(position);},
  /** Write the rectangles at `t` through `io.write(id, rect)`. Writes are absolute and skipped for an object already at that rectangle, so calling it twice, or while seeking back and forth, never applies a change twice.
   * `io.measure` is optional: with it, an object is written only if it is not already there. */
  apply:(t,io)=>{
   const s=stale();if(s)return s;
   if(!io||typeof io.write!=='function')return failure('invalid-input','apply needs io.write');
   const r=rectsAt(t),done=[];
   for(const [id,rect] of Object.entries(r.rects)){
    const last=lastApplied.get(id),now=io.measure?.(id);
    const same=r2=>r2&&Math.abs(r2.x-rect.x)<=EPS&&Math.abs(r2.y-rect.y)<=EPS&&Math.abs(r2.width-rect.width)<=EPS&&Math.abs(r2.height-rect.height)<=EPS;
    if(io.measure?same(now):same(last))continue;
    io.write(id,copy(rect));lastApplied.set(id,copy(rect));done.push(id);
   }
   return {ok:true,outcome:done.length?'applied':'unchanged',applied:done,rects:r.rects,...(r.absent?{absent:r.absent}:{})};
  },
  forget:()=>{lastApplied=new Map();}
 };
 return api;
};

/** Combine bakes that play together (different objects) or one after another (the same object at different times). Spaces must match.
 * @example const both=mergeBakes([labelsBake,arrowsBake]);
 */
export const mergeBakes=bakes=>{
 try{
  if(!Array.isArray(bakes)||!bakes.length)bad('invalid-input','mergeBakes needs a list of bakes');
  const checked=bakes.map(b=>{const c=checkBake(b);if(!c.ok)bad(c.reason,c.message,c.detail);return c.bake;});
  const first=checked[0];
  for(const b of checked)if(stable(b.space)!==stable(first.space))bad('space-mismatch','Bakes in different coordinate spaces cannot be merged',{expected:first.space,actual:b.space});
  const tracks={};
  for(const b of checked)for(const id of b.ids){
   const t=b.tracks[id];
   if(!tracks[id]){tracks[id]={times:[...t.times],rects:t.rects.map(r=>[...r]),...(t.gaps?{gaps:[...t.gaps]}:{}),...(t.cuts?{cuts:[...t.cuts]}:{})};continue;}
   const prev=tracks[id];
   if(t.times[0]<=prev.times.at(-1))bad('duplicate-id',`${id} is driven by two bakes at overlapping times`,{ids:[id]});
   // one run after another: the object does not exist between them, so the join is a gap
   const offset=prev.times.length;
   prev.times.push(...t.times);prev.rects.push(...t.rects.map(r=>[...r]));
   prev.gaps=[...(prev.gaps??[]),offset,...(t.gaps??[]).map(i=>i+offset)];
   if(t.cuts?.length)prev.cuts=[...(prev.cuts??[]),...t.cuts.map(i=>i+offset)];
  }
  const edits=checked.flatMap(b=>clone(b.edits??[]));
  const distinct=key=>[...new Set(checked.map(b=>stable(key(b))))];
  const fp=checked.map(b=>b.source.fingerprint).join('+');
  const {authoring:_a,edits:_e,...base}=first;void _a;void _e;
  return {ok:true,bake:{...base,source:{fingerprint:distinct(b=>b.source).length===1?first.source.fingerprint:fp,...(distinct(b=>b.source).length===1?{...first.source}:{merged:checked.map(b=>b.source)})},
   solver:distinct(b=>b.solver).length===1?first.solver:{fingerprint:checked.map(b=>b.solver.fingerprint).join('+'),merged:checked.map(b=>b.solver)},
   ids:Object.keys(tracks).sort(),tracks,mode:'frames',interpolation:first.interpolation,request:{times:[...new Set(Object.values(tracks).flatMap(t=>t.times))].sort((a,b)=>a-b)},
   merged:checked.length,...(edits.length?{edits}:{})}};
 }catch(error){return caught(error);}
};

/** Edit one sample of a bake by hand. Returns a new bake (the old one is untouched) that records the edit; static data you can keep editing.
 * Restoring procedural bindings with `unbake` discards edits and says so.
 * @example const next=editBake(bake,{id:'Label#1',time:.5,rect});
 */
export const editBake=(bake,{id,time,rect})=>{
 try{
  const c=checkBake(bake);if(!c.ok)return c;
  if(!c.bake.tracks[id])return failure('unknown-target',`The bake has no track for ${id}`,{ids:[id]});
  if(!finite(time)||!isRect(rect))return failure('invalid-input','edit needs a finite time and a rectangle');
  const next=clone(c.bake),t=next.tracks[id];
  const i=t.times.findIndex(x=>Math.abs(x-time)<=EPS);
  if(i>=0)t.rects[i]=[rect.x,rect.y,rect.width,rect.height];
  else{
   let k=t.times.findIndex(x=>x>time);
   // a new sample may only refine motion that exists and is interpolated: not outside the object's life, not in a gap, not inside a cut
   if(k<=0||(t.gaps??[]).includes(k)||(t.cuts??[]).includes(k))return failure('invalid-input',`${id} does not move smoothly at t=${time} (before its first sample, after its last, in a gap or across a cut): edit an existing sample time instead`,{ids:[id],time});
   t.times.splice(k,0,time);t.rects.splice(k,0,[rect.x,rect.y,rect.width,rect.height]);
   for(const key of ['gaps','cuts'])if(t[key])t[key]=t[key].map(v=>v>=k?v+1:v);
  }
  next.edits=[...(next.edits??[]),{id,time,rect:copy(rect)}];
  return {ok:true,bake:next};
 }catch(error){return caught(error);}
};

/** Restore the procedural side: the authoring that was kept when baking. Samples alone never reveal the rules that produced them, so a bake without `authoring`
 * answers `inverse-impossible`. Edits made to the samples are not carried back; they are listed as `discarded`.
 * @example const back=unbake(bake); if(back.ok) binding.restore(back.authoring.snapshot);
 */
export const unbake=bake=>{
 const c=checkBake(bake);if(!c.ok)return c;
 if(c.bake.authoring===undefined)return failure('inverse-impossible',
  c.bake.merged?'Merged bakes drop their authoring: restore each source bake instead':'This bake kept no authoring, and rules cannot be recovered from samples. Bake again with the authoring, or rebuild the bindings by hand',{merged:!!c.bake.merged});
 return {ok:true,authoring:clone(c.bake.authoring),discarded:clone(c.bake.edits??[]),source:clone(c.bake.source),solver:clone(c.bake.solver)};
};

/** Bake again with the same times and mode (what `request` recorded), keeping the authoring. Use it after an input changed. On failure the old bake is returned as `retained`.
 * Hand edits belong to the old samples: the result lists them as `discarded` (like `unbake`), or with `keepEdits: true` they are applied again on top of the new bake (an edit that no longer fits is listed as `discarded`).
 * @example const next=rebake(bake,{solveAt,source:{fingerprint:'scene-v4'},solver:{fingerprint:'labels'}});
 */
export const rebake=(bake,options={})=>{
 const c=checkBake(bake);if(!c.ok)return c;
 const b=c.bake,{keepEdits=false,...rest}=options,edits=b.edits??[];
 const r=bakePlacements({times:b.request?.times??[],space:b.space,source:options.source??b.source,solver:options.solver??b.solver,mode:b.mode,tolerance:b.tolerance,interpolation:b.interpolation,
  authoring:options.authoring??b.authoring,previous:b,...rest});
 if(!r.ok)return r;
 if(!keepEdits||!edits.length)return {...r,discarded:clone(edits)};
 let next=r.bake;const discarded=[];
 for(const e of edits){const applied=editBake(next,e);if(applied.ok)next=applied.bake;else discarded.push(clone(e));}
 return {ok:true,bake:next,discarded};
};

/** Compare baked geometry with procedural geometry at every kept sample time and at the midpoints between them (where interpolation is tested), within a tolerance.
 * `procedural(t)` returns `{ id: Rect }` (or `{ ok, rects }`). `baked` defaults to the bake's own replay; pass your own to compare rendered measurements of both sides instead.
 * @example const report=compareBake(bake,t=>solveAt(t),{tolerance:1e-3});
 */
export const compareBake=(bake,procedural,{tolerance=1e-6,baked,times}={})=>{
 try{
  const track=createBakedTrack(bake),read=r=>r?.rects??r;
  const get=baked??(t=>track.at(t));
  const keys=times??track.frames;
  const probes=[];
  keys.forEach((t,i)=>{probes.push({t,kind:'keyframe'});if(!times&&i+1<keys.length)probes.push({t:(t+keys[i+1])/2,kind:'intermediate'});});
  let max=0;const violations=[],perId={};
  for(const p of probes){
   const a=read(procedural(p.t)),b=read(get(p.t));
   if(a&&a.ok===false)return failure('bake-failed',`The procedural side failed at t=${p.t}`,{time:p.t});
   for(const id of Object.keys(a??{})){
    // between two samples the bake cannot know when an object appears or leaves, so only a keyframe time can call a missing object a deviation
    if(!b?.[id]){if(p.kind==='keyframe')violations.push({id,time:p.t,kind:p.kind,reason:'missing'});continue;}
    let d=0;for(const k of ['x','y','width','height'])d=Math.max(d,Math.abs(a[id][k]-b[id][k]));
    perId[id]=Math.max(perId[id]??0,d);max=Math.max(max,d);
    if(d>tolerance)violations.push({id,time:p.t,kind:p.kind,deviation:d});
   }
  }
  return {ok:!violations.length,max,tolerance,perId,probes:probes.length,violations,
   intermediate:violations.filter(v=>v.kind==='intermediate').length};
 }catch(error){return caught(error);}
};

/** A holder for the last good bake: a failed or cancelled bake leaves `current` as it was.
 * @example const store=createBakeStore(); store.bake(options); store.current;
 */
export const createBakeStore=()=>{
 let current=null;
 return {
  get current(){return current;},
  bake(options){const r=bakePlacements({...options,previous:current??options.previous});if(r.ok)current=r.bake;return r;},
  rebake(options){if(!current)return failure('no-bake','Nothing to rebake');const r=rebake(current,options);if(r.ok)current=r.bake;return r;},
  clear(){current=null;}
 };
};

/** Bake what a binding (constrain#36) places over time. The binding's snapshot is kept as the authoring, so `restoreBinding` can bring the live binding back.
 * `problemAt(t)` returns the placement problem at time t. The binding itself is not changed: every sample is solved with `binding.probe` (the current rules, pins and parameters on a detached copy, so a paused or held binding still bakes its constrained values, and no observer, cache, statistic or pose of the live binding moves).
 * @example const baked=bakeBinding(binding,{times,problemAt,source:{fingerprint:'scene-v3'}});
 */
export const bakeBinding=(binding,{times,problemAt,source,mode='frames',tolerance,signal,previous}={})=>{
 if(!binding||typeof binding.probe!=='function')return failure('invalid-input','bakeBinding needs a binding');
 let snap;
 try{snap=binding.snapshot();}catch(error){return caught(error);}
 return bakePlacements({times,mode,tolerance,signal,previous,source,solver:{fingerprint:String(binding.fingerprint),settings:{mode:binding.mode}},authoring:{kind:'binding',snapshot:snap},
  solveAt:t=>{const r=binding.probe(problemAt(t),{time:t});return r.ok?{rects:Object.fromEntries(r.placements.map(p=>[p.id,p.rect]))}:r;}});
};
/** Restore a live binding from a bake made by `bakeBinding`: its flags, pins and drivers return, and control is handed back. The rule builders must already be registered.
 * @example restoreBinding(binding,bake);
 */
export const restoreBinding=(binding,bake)=>{
 const back=unbake(bake);if(!back.ok)return back;
 if(back.authoring?.kind!=='binding')return failure('inverse-impossible','The authoring in this bake is not a binding snapshot');
 const r=binding.restore(back.authoring.snapshot);if(!r.ok)return r;
 binding.unhold();binding.resume();
 return {ok:true,outcome:'applied',discarded:back.discarded};
};
