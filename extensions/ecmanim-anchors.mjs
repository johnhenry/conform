// Measured typography and graphic anchors (constrain#31).
//
// Everything here is plain arithmetic over structural measurements. An anchor
// is a fixed, immutable offset measured from the owning rectangle plus a
// symbolic reference to that rectangle's edge, so the anchor moves with the
// object and the offset itself is never solved for. Nothing imports ecmanim.
export const TEXT_ANCHORS=Object.freeze(['firstBaseline','lastBaseline','capHeightTop','xHeightTop','layoutTop','layoutBottom','inkTop','inkBottom','layoutLeft','layoutRight','inkLeft','inkRight']);
/** Axis-only anchors: one coordinate of the rectangle. `edge:left` is the x of the left edge; `centerX` the x of the center. */
export const EDGE_ANCHORS=Object.freeze(['edge:left','edge:right','edge:top','edge:bottom','centerX','centerY']);
/** Points computed exactly from the rectangle. A sampled duplicate of any of these is ignored. */
export const POINT_ANCHORS=Object.freeze(['top-left','top-right','bottom-left','bottom-right','center']);
/** Edge midpoints as points, matching ecmanim's `measureAnchors`. A sampled value wins (ecmanim measures the ink box); otherwise the rectangle's midpoint. */
export const MIDPOINT_ANCHORS=Object.freeze(['top','bottom','left','right']);
const SAMPLED_NOTE='A sampled anchor is a fixed offset from the rectangle. It follows translations only; re-measure after the shape, rotation or scale changes.';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
/** Read a rectangle from a Rect or an ecmanim style `{ok:true,rect}` result. Returns null when unavailable. */
export const rectOf=value=>{
 if(value&&value.ok===true&&value.rect)value=value.rect;
 else if(value&&value.ok===false)return null;
 return value&&['x','y','width','height'].every(k=>finite(value[k]))?value:null;
};
const unavailable=(metric,detail)=>({ok:false,reason:'metric-unavailable',category:'missing',message:`${metric} is not available for this measurement`,detail:{metric,...detail}});
const quality=(text,key)=>text?.quality?.[key];

/** Which y (scene units, Y-up) or x a typographic anchor sits at, or the reason it is unavailable.
 * A value of 0 is a real measurement; null, undefined and non-numbers are missing. */
export const textAnchorValue=(text,name)=>{
 if(!text||typeof text!=='object')return unavailable(name,{why:'no-text-metrics'});
 const lines=Array.isArray(text.lines)?text.lines:[];
 const line=name==='lastBaseline'?lines.at(-1):lines[0];
 const baseline=l=>finite(l?.baseline)?{ok:true,value:l.baseline,quality:quality(text,'baselines')??'measured'}:unavailable(name==='lastBaseline'?'lastBaseline':'firstBaseline',{why:'no-baseline',quality:quality(text,'baselines')});
 const rel=(base,metric,key)=>{
  if(!base.ok)return base;
  if(!finite(text[metric]))return unavailable(metric,{why:'no-'+metric,quality:quality(text,key)});
  return {ok:true,value:base.value+text[metric],quality:quality(text,key)??'measured'};
 };
 switch(name){
  case 'firstBaseline':case 'lastBaseline':return {axis:'y',...baseline(line)};
  case 'capHeightTop':return {axis:'y',...rel(baseline(lines[0]),'capHeight','capHeight')};
  case 'xHeightTop':return {axis:'y',...rel(baseline(lines[0]),'xHeight','verticalMetrics')};
  default:{
   const ink=name.startsWith('ink'),box=rectOf(ink?text.ink:text.layout);
   if(!box)return {axis:/Left|Right/.test(name)?'x':'y',...unavailable(name,{why:ink?'no-ink':'no-layout',quality:quality(text,ink?'ink':'layout')})};
   const side=name.slice(ink?3:6),q=quality(text,ink?'ink':'layout')??'measured';
   return side==='Top'?{axis:'y',ok:true,value:box.y+box.height,quality:q}:side==='Bottom'?{axis:'y',ok:true,value:box.y,quality:q}:side==='Left'?{axis:'x',ok:true,value:box.x,quality:q}:{axis:'x',ok:true,value:box.x+box.width,quality:q};
  }
 }
};

const sampleOf=(name,value)=>{
 if(value?.ok===false)return {ok:false,reason:typeof value.reason==='string'?value.reason:'unavailable'};
 const p=value?.ok===true?value.point??value:value;
 if(!finite(p?.x)||!finite(p?.y))return {ok:false,invalid:true,reason:`Anchor ${name} must be a finite point`};
 return {ok:true,point:{x:p.x,y:p.y}};
};
const isReport=a=>a&&typeof a==='object'&&a.anchors&&typeof a.anchors==='object'&&!finite(a.anchors.x)&&('undefinedAnchors' in a||'pathSamples' in a||'stamp' in a||'basisUsed' in a);
/** Read an item's `anchors` input: a map of name to point (or `{ok,point}` / `{ok:false,reason}`), or ecmanim's whole
 * `measureAnchors` report (`{anchors, undefinedAnchors: [{anchor, reason}], pathSamples, stamp, basisUsed}`).
 * Returns `{points, unavailable, pathSamples, space, basisUsed}` as plain data, or `{error}` for malformed input. */
export const readAnchors=raw=>{
 const out={points:{},unavailable:{},pathSamples:[],space:undefined,basisUsed:undefined};
 if(raw===undefined||raw===null)return out;
 if(typeof raw!=='object'||Array.isArray(raw))return {error:'anchors must be a map of names to points or a measureAnchors report'};
 const report=isReport(raw),map=report?raw.anchors:raw;
 if(report){
  out.space=raw.stamp?.space;out.basisUsed=raw.basisUsed;
  for(const u of raw.undefinedAnchors??[])if(u&&typeof u.anchor==='string')out.unavailable[u.anchor]=typeof u.reason==='string'?u.reason:'undefined';
  const ps=raw.pathSamples??[];
  if(!Array.isArray(ps))return {error:'pathSamples must be an array of points'};
  for(const [i,p] of ps.entries()){const r=sampleOf(`path:${i}`,p);if(!r.ok)return {error:r.reason};out.pathSamples.push(r.point);}
 }
 for(const [name,value] of Object.entries(map)){
  const r=sampleOf(name,value);
  if(r.invalid)return {error:r.reason,anchor:name};
  if(r.ok)out.points[name]=r.point;else out.unavailable[name]=r.reason;
 }
 return out;
};
const unavailableAnchor=(name,reason)=>({ok:false,reason:'anchor-unavailable',category:'missing',message:`${name} is unavailable: ${reason}`,detail:{anchor:name,reason}});

/** Resolve an anchor on one item. `item` is `{rect, text?, anchors?}` in scene space (Y-up); `anchors` is the output of `readAnchors`.
 * The result carries `edge` (the rectangle edge it hangs from: left, top...) and a fixed `offset`
 * measured downward (y) or rightward (x) from that edge, so the symbolic reference is `ref[edge].plus(offset)`.
 * Kinds: `rect` (computed from the rectangle, exact), `measured` (text metrics), `sampled` (a fixed point from ecmanim). */
export const resolveAnchor=(item,name)=>{
 const rect=item.rect,top=rect.y+rect.height,a=item.anchors??{points:{},unavailable:{},pathSamples:[]};
 const point=(kind,p,extra)=>({ok:true,kind,axis:'point',exact:kind==='rect',point:{x:p.x,y:p.y},edgeX:'left',edgeY:'top',offsetX:p.x-rect.x,offsetY:top-p.y,...extra});
 if(name==='centerX'||name==='centerY')return {ok:true,kind:'rect',axis:name==='centerX'?'x':'y',edge:name,offset:0,exact:true};
 if(typeof name==='string'&&name.startsWith('edge:')){
  const side=name.slice(5);
  if(!['left','right','top','bottom'].includes(side))return {ok:false,reason:'unknown-anchor',category:'missing',message:`Unknown anchor ${name}`,detail:{anchor:name}};
  return {ok:true,kind:'rect',axis:side==='left'||side==='right'?'x':'y',edge:side,offset:0,exact:true};
 }
 if(POINT_ANCHORS.includes(name)){
  const [v,h]=name==='center'?['center','center']:name.split('-');
  const x=h==='left'?0:h==='right'?rect.width:rect.width/2,y=v==='top'?0:v==='bottom'?rect.height:rect.height/2;
  return point('rect',{x:rect.x+x,y:top-y});
 }
 if(MIDPOINT_ANCHORS.includes(name)){
  if(a.points[name])return point('sampled',a.points[name],{note:SAMPLED_NOTE});
  const mid={top:{x:rect.x+rect.width/2,y:top},bottom:{x:rect.x+rect.width/2,y:rect.y},left:{x:rect.x,y:rect.y+rect.height/2},right:{x:rect.x+rect.width,y:rect.y+rect.height/2}}[name];
  return point('rect',mid);
 }
 if(TEXT_ANCHORS.includes(name)){
  const found=textAnchorValue(item.text,name);
  if(!found.ok)return found;
  const exact=found.quality==='measured',base={ok:true,kind:'measured',axis:found.axis,exact,quality:found.quality,provisional:!!item.text?.provisional};
  return found.axis==='x'?{...base,edge:'left',offset:found.value-rect.x}:{...base,edge:'top',offset:top-found.value};
 }
 const path=/^path:(\d+)$/.exec(name);
 if(path){
  const p=a.pathSamples[Number(path[1])];
  return p?point('sampled',p,{note:SAMPLED_NOTE}):unavailableAnchor(name,a.pathSamples.length?`only ${a.pathSamples.length} path samples were measured`:'no path samples were measured');
 }
 if(a.points[name])return point('sampled',a.points[name],{note:SAMPLED_NOTE});
 if(a.unavailable[name]!==undefined)return unavailableAnchor(name,a.unavailable[name]);
 return {ok:false,reason:'unknown-anchor',category:'missing',message:`Unknown anchor ${name}`,detail:{anchor:name}};
};
