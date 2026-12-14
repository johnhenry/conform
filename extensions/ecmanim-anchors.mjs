// Measured typography and graphic anchors (constrain#31).
//
// Everything here is plain arithmetic over structural measurements. An anchor
// is a fixed, immutable offset measured from the owning rectangle plus a
// symbolic reference to that rectangle's edge, so the anchor moves with the
// object and the offset itself is never solved for. Nothing imports ecmanim.
export const TEXT_ANCHORS=Object.freeze(['firstBaseline','lastBaseline','capHeightTop','xHeightTop','layoutTop','layoutBottom','inkTop','inkBottom','layoutLeft','layoutRight','inkLeft','inkRight']);
export const RECT_ANCHORS=Object.freeze(['left','right','top','bottom','centerX','centerY']);
export const POINT_ANCHORS=Object.freeze(['top-left','top-right','bottom-left','bottom-right','center']);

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

/** Resolve an anchor on one item. `item` is `{rect, text?, anchors?}` in scene space (Y-up).
 * The result carries `edge` (the rectangle edge it hangs from: left, top...) and a fixed `offset`
 * measured downward (y) or rightward (x) from that edge, so the symbolic reference is `ref[edge].plus(offset)`. */
export const resolveAnchor=(item,name)=>{
 const rect=item.rect,top=rect.y+rect.height;
 if(RECT_ANCHORS.includes(name)){
  const axis=['left','right','centerX'].includes(name)?'x':'y';
  return {ok:true,kind:'symbolic',axis,edge:name,offset:0,exact:true};
 }
 if(TEXT_ANCHORS.includes(name)){
  const found=textAnchorValue(item.text,name);
  if(!found.ok)return found;
  const exact=found.quality==='measured',base={ok:true,kind:'measured',axis:found.axis,exact,quality:found.quality,provisional:!!item.text?.provisional};
  return found.axis==='x'?{...base,edge:'left',offset:found.value-rect.x}:{...base,edge:'top',offset:top-found.value};
 }
 const sampled=item.anchors?.[name];
 if(sampled!==undefined){
  const p=sampled?.ok===true?sampled.point??sampled:sampled;
  if(sampled?.ok===false)return {ok:false,reason:'anchor-unavailable',category:'missing',message:`${name} is unavailable`,detail:{anchor:name,reason:sampled.reason}};
  if(!finite(p?.x)||!finite(p?.y))return {ok:false,reason:'invalid-input',category:'invalid',message:`Anchor ${name} must be a finite point`,detail:{anchor:name}};
  return {ok:true,kind:'sampled',axis:'point',exact:false,point:{x:p.x,y:p.y},edgeX:'left',edgeY:'top',offsetX:p.x-rect.x,offsetY:top-p.y,
   note:'A sampled anchor is a fixed offset from the rectangle. It follows translations only; re-measure after the shape, rotation or scale changes.'};
 }
 if(POINT_ANCHORS.includes(name)){
  const [v,h]=name==='center'?['center','center']:name.split('-');
  const x=h==='left'?0:h==='right'?rect.width:rect.width/2,y=v==='top'?0:v==='bottom'?rect.height:rect.height/2;
  return {ok:true,kind:'symbolic',axis:'point',edgeX:'left',edgeY:'top',offsetX:x,offsetY:y,point:{x:rect.x+x,y:top-y},exact:true};
 }
 return {ok:false,reason:'unknown-anchor',category:'missing',message:`Unknown anchor ${name}`,detail:{anchor:name}};
};
