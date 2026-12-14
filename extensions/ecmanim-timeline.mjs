// Prototype: time-dependent parameters and relationship transitions (constrain#37).
//
// Prototype status: the API below is tested and usable, but it is deliberately thin and may change before it is called stable.
// A track is a numeric parameter over explicit timestamps. A timeline feeds tracks to arrangements (rule builders) and switches
// between arrangements at keyframes, either with a jump or with a blend. Everything is a pure function of the time you ask for:
// no clock, no renderer, and the source measurements are never mutated, so seeking, reversing and repeating are all the same call.
// Tracks are plain `value(t)` functions, so they plug straight into ecmanim trackers (`tracker.setValue(track.value(t))`).
import {createScene,failure,caught,categoryOf} from './ecmanim-scene.mjs';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};

const BACK=1.70158;
/** Named easings. `monotone` says whether inverse interpolation is unambiguous for the whole segment. */
export const easings=Object.freeze({
 linear:{f:p=>p,monotone:true},
 easeIn:{f:p=>p*p,monotone:true},
 easeOut:{f:p=>1-(1-p)*(1-p),monotone:true},
 easeInOut:{f:p=>p<.5?2*p*p:1-2*(1-p)*(1-p),monotone:true},
 cubicInOut:{f:p=>p<.5?4*p*p*p:1-(-2*p+2)**3/2,monotone:true},
 backOut:{f:p=>1+(BACK+1)*(p-1)**3+BACK*(p-1)**2,monotone:false},
 hold:{hold:true,monotone:true},
 step:{step:true,monotone:true}
});
const easingOf=(e,at)=>{
 if(e===undefined)return easings.linear;
 if(typeof e==='function'){
  const f0=e(0),f1=e(1);
  if(!finite(f0)||!finite(f1)||Math.abs(f0)>1e-6||Math.abs(f1-1)>1e-6)bad('invalid-input',`${at}: a custom easing must return 0 at progress 0 and 1 at progress 1 (it returned ${f0} and ${f1}); otherwise the value jumps at a keyframe`,{f0,f1});
  return {f:e,monotone:false,custom:true};
 }
 if(typeof e==='string'&&easings[e])return easings[e];
 bad('invalid-input',`${at}: easing is a name (${Object.keys(easings).join(', ')}) or a function`);
};
const wrapEase=(e)=>({name:typeof e==='string'?e:undefined});
void wrapEase;

/** A numeric parameter over time.
 * `keyframes: [{ t, value, easing? }]`, sorted by time. The easing of a keyframe shapes the segment that starts there: a name (`linear`, `easeIn`, `easeOut`, `easeInOut`, `cubicInOut`,
 * `backOut`, `hold`, `step`) or a function from progress 0..1. `hold` keeps its own value until the next keyframe; `step` takes the next value as soon as it starts.
 * Two keyframes at the same time make a jump: `value(t, { side: 'left' | 'right' })` reads either side (default `'right'`). Asking for a `side` reads the limit from that side, also at a single `hold` or `step` keyframe: `hold` still shows the previous
 * value from the left, `step` already shows the next value from the right (without a side the value at a keyframe is its own). A custom easing must return 0 at 0 and 1 at 1 (a TypeError with reason `invalid-input` otherwise), so a segment always ends at its keyframe's value.
 * The reversed track pairs `track.value(t, { side })` with `reversed.value(start + end - t, { side: the other side })` everywhere.
 * `extrapolate: 'clamp'` (default) holds the end values outside the range; `'reject'` makes `sample` fail and `value` throw a RangeError.
 * @example const gap=createTrack([{t:0,value:.2,easing:'easeInOut'},{t:2,value:1}]); gap.value(1);
 */
export const createTrack=(keyframes,options={})=>{
 if(!Array.isArray(keyframes)||!keyframes.length)bad('invalid-input','A track needs at least one keyframe');
 const extrapolate=options.extrapolate??'clamp';
 if(!['clamp','reject'].includes(extrapolate))bad('invalid-input','extrapolate accepts clamp or reject');
 const kf=keyframes.map((k,i)=>{
  if(!k||!finite(k.t)||!finite(k.value))bad('invalid-input',`keyframe ${i} needs finite t and value`);
  if(i&&k.t<keyframes[i-1].t)bad('invalid-input',`keyframe ${i} goes back in time`,{index:i});
  return {t:k.t,value:k.value,easing:k.easing,e:easingOf(k.easing,`keyframe ${i}`)};
 });
 let run=1;for(let i=1;i<kf.length;i++){run=kf[i].t===kf[i-1].t?run+1:1;if(run>2)bad('invalid-input','At most two keyframes may share a time (a jump)',{index:i});}
 const start=kf[0].t,end=kf.at(-1).t;
 const evalSeg=(i,t)=>{
  const a=kf[i],b=kf[i+1];
  if(a.e.hold)return a.value;
  if(a.e.step)return b.value;
  const p=Math.min(1,Math.max(0,(t-a.t)/(b.t-a.t)));
  return a.value+(b.value-a.value)*a.e.f(p);
 };
 const sample=(t,o={})=>{
  const side=o?.side??'right',explicit=o?.side!==undefined;
  if(!finite(t))return failure('invalid-input','t must be finite');
  if(!['left','right'].includes(side))return failure('invalid-input','side accepts left or right');
  if(t<start||t>end){
   if(extrapolate==='reject')return failure('domain',`t=${t} is outside the track (${start} to ${end})`,{t,start,end});
   return {ok:true,value:t<start?kf[0].value:kf.at(-1).value,clamped:true,t,side};
  }
  const same=kf.map((k,i)=>i).filter(i=>kf[i].t===t);
  // the limit from the right of keyframe i is the start of the segment that leaves it (`step` already takes the next value); from the left it is the end of the segment that arrives
  // (`hold` still shows the previous value). The two sides of a reversed track therefore swap.
  const right=i=>{const a=kf[i],b=kf[i+1];return b&&a.e.step?b.value:a.value;};
  const left=i=>{const a=kf[i-1];return a&&a.e.hold?a.value:kf[i].value;};
  // without an explicit side the value AT a keyframe is its own value (the second one of a jump); a side asks for the limit
  if(same.length===2)return {ok:true,value:!explicit&&side==='right'?kf[same[1]].value:side==='right'?right(same[1]):left(same[0]),t,side,jump:true};
  if(same.length===1)return {ok:true,value:!explicit?kf[same[0]].value:side==='right'?right(same[0]):left(same[0]),t,side};
  let i=0;for(let k=0;k<kf.length;k++)if(kf[k].t<t)i=k;
  return {ok:true,value:evalSeg(i,t),t,side,segment:i};
 };
 const value=(t,o)=>{const r=sample(t,o);if(!r.ok)throw Object.assign(new RangeError(r.message),{reason:r.reason,category:r.category});return r.value;};
 /** Every time at which the track equals `target`: isolated `times`, constant `intervals`, and whether the answer is ambiguous (several answers, or a non-monotone easing). */
 const inverse=(target,{resolution=128}={})=>{
  if(!finite(target))return failure('invalid-input','inverse needs a finite value');
  const times=[],intervals=[];let nonMonotone=false;
  const push=t=>{if(!times.some(x=>Math.abs(x-t)<1e-9))times.push(t);};
  for(let i=0;i<kf.length-1;i++){
   const a=kf[i],b=kf[i+1];
   if(b.t===a.t){if(a.value===target)push(a.t);if(b.value===target)push(b.t);continue;}
   if(a.e.hold){if(a.value===target)intervals.push([a.t,b.t]);continue;}
   if(a.e.step){if(a.value===target)push(a.t);if(b.value===target)intervals.push([a.t,b.t]);continue;}
   if(a.value===b.value&&a.e.monotone){if(a.value===target)intervals.push([a.t,b.t]);continue;}
   const g=p=>a.value+(b.value-a.value)*a.e.f(p)-target;
   const before=times.length+intervals.length;
   const gs=[];for(let k=0;k<=resolution;k++)gs.push(g(k/resolution));
   if(gs[0]===0)push(a.t);
   for(let k=1;k<=resolution;k++){
    const p=k/resolution,pp=(k-1)/resolution,cur=gs[k],prev=gs[k-1];
    if(cur===0)push(a.t+p*(b.t-a.t));
    else if(prev!==0&&prev*cur<0){
     let lo=pp,hi=p,glo=prev;
     for(let n=0;n<60;n++){const mid=(lo+hi)/2,gm=g(mid);if(gm*glo<=0)hi=mid;else{lo=mid;glo=gm;}}
     push(a.t+((lo+hi)/2)*(b.t-a.t));
    }
    // a root that only touches zero (a tangent) has no sign change: look for a minimum of |g| between neighbours and accept it when it reaches zero
    if(k<resolution&&cur!==0&&Math.sign(prev)===Math.sign(cur)&&Math.sign(gs[k+1])===Math.sign(cur)&&Math.abs(cur)<=Math.abs(prev)&&Math.abs(cur)<=Math.abs(gs[k+1])){
     let lo=pp,hi=(k+1)/resolution;
     for(let n=0;n<80;n++){const m1=lo+(hi-lo)/3,m2=hi-(hi-lo)/3;if(Math.abs(g(m1))<Math.abs(g(m2)))hi=m2;else lo=m1;}
     const pm=(lo+hi)/2;
     if(Math.abs(g(pm))<=1e-9*Math.max(1,Math.abs(target)))push(a.t+pm*(b.t-a.t));
    }
   }
   if(!a.e.monotone&&times.length+intervals.length-before>1)nonMonotone=true;
  }
  times.sort((x,y)=>x-y);
  return {ok:true,times,intervals,ambiguous:times.length+intervals.length>1,...(nonMonotone?{note:'A non-monotone easing reached this value more than once in one segment; every solution is listed'}:{})};
 };
 const track={
  start,end,duration:end-start,extrapolate,
  keyframes:kf.map(k=>({t:k.t,value:k.value,...(k.easing!==undefined?{easing:k.easing}:{})})),
  sample,value,inverse,
  /** Values at explicit timestamps, in any order. A pure function: the same times give the same numbers forward, backward or shuffled. */
  values:(times,o)=>times.map(t=>value(t,o)),
  /** The same track played backward: `reversed.value(t)` is `track.value(start + end - t)`. */
  reverse:()=>{
   const flip=e=>e===undefined||e==='linear'?e:e==='easeIn'?'easeOut':e==='easeOut'?'easeIn':typeof e==='function'?(p=>1-e(1-p)):e==='backOut'?(p=>1-easings.backOut.f(1-p)):e==='hold'?'step':e==='step'?'hold':e;
   const n=kf.length,out=[];
   for(let i=n-1;i>=0;i--){const prevEase=i>0?kf[i-1].easing:undefined;out.push({t:start+end-kf[i].t,value:kf[i].value,...(i>0?{easing:flip(prevEase)}:{})});}
   return createTrack(out,{extrapolate});
  },
  toJSON:()=>{
   if(kf.some(k=>typeof k.easing==='function'))return {portable:false};
   return {version:1,extrapolate,keyframes:track.keyframes};
  }
 };
 return Object.freeze(track);
};

const lerp=(a,b,w)=>a+(b-a)*w;
const lerpRect=(a,b,w)=>({x:lerp(a.x,b.x,w),y:lerp(a.y,b.y,w),width:lerp(a.width,b.width,w),height:lerp(a.height,b.height,w)});
const asTrack=(v,name)=>{
 if(typeof v==='number')return {value:()=>v};
 if(typeof v==='function')return {value:v};
 if(v&&typeof v.value==='function')return v;
 bad('invalid-input',`Parameter ${name} is a number, a function of time or a track`);
};

/** Arrangements (rule builders) switched on a schedule, with parameters that change over time.
 * Options: the scene options (`frame`, `safe`, `space`, `items`), `parameters` (`{ name: number | (t) => number | Track }`),
 * `arrangements` (`{ name: (scene, { params, time }) => RuleGroup }`), `schedule` (`[{ at, arrangement, transition?: { duration, easing? } }]` sorted by `at`).
 * A switch without a transition jumps; with one, positions blend from the old arrangement to the new while both read the same parameters, so there is no jump at either end.
 * Nothing is mutated: every evaluation solves a fresh scene from the original measurements.
 * @example const tl=createTimeline({frame,items,parameters:{gap:createTrack([{t:0,value:.2},{t:2,value:1}])},arrangements:{beside:(s,{params})=>[...]},schedule:[{at:0,arrangement:'beside'}]});
 */
export const createTimeline=(options={})=>{
 const {frame,safe=frame,space,items,parameters={},arrangements={},schedule=[]}=options;
 if(!frame||!Array.isArray(items))bad('invalid-input','A timeline needs a frame and items');
 const tracks=Object.fromEntries(Object.entries(parameters).map(([k,v])=>[k,asTrack(v,k)]));
 for(const [name,a] of Object.entries(arrangements))if(typeof a!=='function')bad('invalid-input',`Arrangement ${name} must be a function`);
 const plan=schedule.map((s,i)=>{
  if(!finite(s.at)||(i&&s.at<schedule[i-1].at))bad('invalid-input',`schedule[${i}] needs a finite at, in order`);
  if(s.arrangement!==null&&!arrangements[s.arrangement])bad('unknown-target',`schedule[${i}] names an unknown arrangement`,{arrangement:s.arrangement});
  const d=s.transition?.duration??0;
  if(s.transition?.easing==='hold'||s.transition?.easing==='step')bad('invalid-input',`schedule[${i}].transition needs a continuous easing`);
  if(!finite(d)||d<0)bad('invalid-input',`schedule[${i}].transition.duration must be zero or more`);
  return {at:s.at,arrangement:s.arrangement,duration:d,easing:easingOf(s.transition?.easing,`schedule[${i}].transition`)};
 });
 const frozenCopy=items.map(i=>JSON.parse(JSON.stringify(i)));
 const paramsAt=(t,hold)=>Object.fromEntries(Object.entries(tracks).map(([k,tr])=>{const v=tr.value(hold??t);if(!finite(v))bad('invalid-input',`Parameter ${k} is not finite at ${t}`,{name:k,time:t});return [k,v];}));
 const solveArrangement=(name,t,hold)=>{
  const scene=createScene({frame,safe,space,items:frozenCopy.map(i=>({...i,rect:copy(i.rect)}))});
  if(name!==null&&name!==undefined){
   const params=paramsAt(t,hold),groups=arrangements[name](scene,{params,time:t});
   if(groups!==undefined&&!(Array.isArray(groups)&&!groups.length)){const r=scene.add(groups);if(!r.ok)return {...r,detail:{...r.detail,arrangement:name,time:t}};}
  }
  return {ok:true,rects:scene.rects};
 };
 const active=t=>{
  let k=-1;for(let i=0;i<plan.length;i++)if(plan[i].at<=t)k=i;
  return k;
 };
 const weight=(entry,t)=>entry.duration>0&&t<entry.at+entry.duration?entry.easing.f?entry.easing.f(Math.min(1,Math.max(0,(t-entry.at)/entry.duration))):0:1;
 // What is in force at time t from schedule index k. A transition blends from whatever was in force just before it, so when a transition starts before the previous one has finished
 // it starts from the previous one's in-progress value (the blends nest) and no position jumps.
 const mix=(k,t,hold)=>{
  const cur=plan[k],w=k===0?1:weight(cur,t);
  if(w>=1){const r=solveArrangement(cur.arrangement,t,hold);return r.ok?{...r,blend:null}:r;}
  const from=mix(k-1,t,hold),to=solveArrangement(cur.arrangement,t,hold);
  if(!from.ok)return from;if(!to.ok)return to;
  return {ok:true,rects:Object.fromEntries(Object.keys(from.rects).map(id=>[id,lerpRect(from.rects[id],to.rects[id],w)])),from:plan[k-1].arrangement,blend:w};
 };
 const evaluate=(t,{freezeParameters}={})=>{
  try{
   if(!finite(t))return failure('invalid-input','t must be finite');
   const k=active(t);
   const hold=freezeParameters;
   if(k<0)return {...solveArrangement(null,t,hold),time:t,arrangement:null,blend:null};
   const r=mix(k,t,hold);
   return r.ok?{...r,time:t,arrangement:plan[k].arrangement,parameters:paramsAt(t,hold)}:r;
  }catch(error){return caught(error);}
 };
 const tl={
  tracks,
  get duration(){return plan.length?plan.at(-1).at+plan.at(-1).duration-plan[0].at:0;},
  /** Accepted geometry at one time. Pure: asking again, out of order or backward gives the same answer. `freezeParameters: tf` reads every parameter at `tf` instead of `t`. */
  evaluate,
  /** Evaluate a list of explicit timestamps. `signal` cancels between samples: the result keeps what was finished and nothing else changes. */
  sample:(times,{signal,...o}={})=>{
   const out=[];
   for(const t of times){
    if(signal?.aborted)return {ok:false,...failure('cancelled','Sampling was cancelled',{done:out.length}),samples:out};
    const r=evaluate(t,o);if(!r.ok)return {...r,samples:out};out.push(r);
   }
   return {ok:true,samples:out};
  },
  /** The size of the jump in any position across time `t`: zero means continuous. Uses a tiny step on each side, so it reports a jump of a discrete switch and about zero for a blend. */
  jumpAt:(t,{epsilon=1e-6}={})=>{
   const a=evaluate(t-epsilon),b=evaluate(t+epsilon);
   if(!a.ok)return a;if(!b.ok)return b;
   let max=0;for(const id of Object.keys(a.rects))for(const k of ['x','y'])max=Math.max(max,Math.abs(a.rects[id][k]-b.rects[id][k]));
   return {ok:true,jump:max,continuous:max<1e-3};
  },
  /** Blend two solved times by a weight, as an interpolating renderer would: `by: 'time'` uses the fraction of time, `by: name` uses the progress of that parameter. */
  interpolate:(t0,t1,t,{by='time'}={})=>{
   const a=evaluate(t0),b=evaluate(t1);if(!a.ok)return a;if(!b.ok)return b;
   let w=(t-t0)/(t1-t0);
   if(by!=='time'){
    const tr=tracks[by];if(!tr)return failure('unknown-target',`Unknown parameter ${by}`,{name:by});
    const p0=tr.value(t0),p1=tr.value(t1);w=p1===p0?0:(tr.value(t)-p0)/(p1-p0);
   }
   return {ok:true,rects:Object.fromEntries(Object.keys(a.rects).map(id=>[id,lerpRect(a.rects[id],b.rects[id],w)])),weight:w};
  },
  /** Compare interpolated positions against a real solve at each sample between `t0` and `t1`. For affine parameters with the same active rules the deviation is zero;
   * a clamp, a switch of arrangement or a soft preference that saturates makes it positive, and `exact` says so. */
  compare:(t0,t1,{samples=9,by='time',tolerance=1e-6}={})=>{
   const rows=[];let max=0;
   for(let i=0;i<=samples;i++){
    const t=t0+(t1-t0)*i/samples,direct=evaluate(t),interp=tl.interpolate(t0,t1,t,{by});
    if(!direct.ok)return direct;if(!interp.ok)return interp;
    let dev=0;for(const id of Object.keys(direct.rects))for(const k of ['x','y'])dev=Math.max(dev,Math.abs(direct.rects[id][k]-interp.rects[id][k]));
    rows.push({t,deviation:dev});max=Math.max(max,dev);
   }
   return {ok:true,max,exact:max<=tolerance,samples:rows,...(max>tolerance?{note:'The solution is not affine in this parameter over this span (a limit, a soft preference or an arrangement change): interpolating positions is an approximation'}:{})};
  }
 };
 return Object.freeze(tl);
};
