// Solve linked windows with Constrain's affine layout (constrain#1, #7).
//
// One component (the links joined by shared members) is one layout: the stage is the container, every member is an
// object, every link is a handful of required rules, and a window's native size limits are required rules too. The
// edited window is an edit with the gesture's anchors (`preserve`); the others follow. Everything is solved in the
// manager's placement coordinates (x from the inline-start edge), so right-to-left needs no mirroring here.
// The functions are pure: the same state, region and request give the same answer, which a policy needs.
import {createLayout,equal,atLeast,atMost} from '../model/index.mjs';
import {solveModel} from '../model/layout.mjs';
import {rightOf,below,equalWidth,equalHeight,alignTop,alignBottom,alignCenterY,alignLeft,alignRight,alignCenterX,aspectRatio} from '../model/recipes.mjs';
import {MIN_SIZE,failure,componentOf,setJudge} from './window-algebra-links.mjs';
export const EPSILON=1e-6;
const FIELDS=['x','y','width','height'];
const round=v=>Math.round(v*1e6)/1e6;
const near=(a,b)=>Math.abs(a-b)<=EPSILON;
export const sameRect=(a,b)=>FIELDS.every(k=>near(a[k],b[k]));
const pick=rect=>({x:rect.x,y:rect.y,width:rect.width,height:rect.height});
/** The anchors a gesture implies. A move keeps both sizes; a resize keeps the edge opposite the grabbed one; a pinch keeps the center. */
export const preserveFor=(kind,intent)=>{
 if(kind==='move')return ['width','height'];
 if(!intent||intent.edge===undefined)return [];
 if(intent.edge==='pinch')return ['centerX','centerY'];
 const logical=intent.logical??{};
 const out=[];
 if(logical.inline==='start')out.push('right');else if(logical.inline==='end')out.push('left');
 if(logical.block==='start')out.push('bottom');else if(logical.block==='end')out.push('top');
 return out;
};
const LIMITS=[['minWidth','width','atLeast'],['minHeight','height','atLeast'],['maxWidth','width','atMost'],['maxHeight','height','atMost']];
/** What a window's native size limits ask of the solver. `null` increments mean none. */
export const limitsOf=constraints=>{
 const c=constraints??{};
 return {
  bounds:LIMITS.filter(([key])=>Number.isFinite(c[key])).map(([key,dimension,kind])=>({key,dimension,kind,value:c[key]})),
  aspect:c.aspectRatio===undefined?null:typeof c.aspectRatio==='number'?{exact:c.aspectRatio}:{min:c.aspectRatio?.min,max:c.aspectRatio?.max},
  steps:{width:Number.isFinite(c.widthIncrement)&&c.widthIncrement>0?{inc:c.widthIncrement,base:Number.isFinite(c.baseWidth)?c.baseWidth:Number.isFinite(c.minWidth)?c.minWidth:0}:null,
   height:Number.isFinite(c.heightIncrement)&&c.heightIncrement>0?{inc:c.heightIncrement,base:Number.isFinite(c.baseHeight)?c.baseHeight:Number.isFinite(c.minHeight)?c.minHeight:0}:null},
 };
};
const onGrid=(value,step)=>{const n=(value-step.base)/step.inc;return Math.abs(n-Math.round(n))*step.inc<=EPSILON;};
const snap=(value,step,min,max)=>{
 let n=Math.round((value-step.base)/step.inc),out=step.base+n*step.inc;
 if(out<min-EPSILON)out+=step.inc;if(out>max+EPSILON)out-=step.inc;
 return out;
};
const describe=(table,name)=>{
 const [kind,a,b]=name.split('|');
 const index=Number(a);
 switch(kind){
  case 'gap':return {kind:'link-gap',link:table.links[index].id,between:table.links[index].members.slice(Number(b),Number(b)+2)};
  case 'size':return {kind:'link-size',link:table.links[index].id,match:table.links[index].size};
  case 'align':return {kind:'link-align',link:table.links[index].id,align:table.links[index].align};
  case 'span':return {kind:'link-span',link:table.links[index].id,window:table.links[index].members.at(-1),across:table.links[index].span};
  case 'limit':return {kind:'native-limit',window:table.ids[index],limit:b,value:table.limit(index,b)};
  case 'aspect':return {kind:'native-limit',window:table.ids[index],limit:'aspectRatio',value:table.limit(index,'aspectRatio')};
  case 'step':return {kind:'native-limit',window:table.ids[index],limit:b==='w'?'widthIncrement':'heightIncrement'};
  case 'pin':return {kind:'pinned',window:table.ids[index],fields:[b]};
  default:return {kind:'unknown'};
 }
};
const SENTENCE={
 'link-gap':b=>`the ${b.link} link keeps ${b.between[0]} and ${b.between[1]} a fixed gap apart`,
 'link-size':b=>`the ${b.link} link keeps equal ${b.match==='both'?'sizes':b.match+'s'}`,
 'link-span':b=>`the ${b.link} link stretches ${b.window} across ${b.across.join(' and ')}`,
 'link-align':b=>`the ${b.link} link aligns ${b.align==='start'?'their start edges':b.align==='end'?'their end edges':'their centers'}`,
 'native-limit':b=>`${b.window} has a ${b.limit} limit${b.value===undefined?'':` of ${b.value}`}`,
 'pinned':b=>`${b.window} was asked to keep ${b.fields.join(' and ')}`,
 'host-policy':b=>`another policy kept ${b.window} from where the links put it`,
 'stage':()=>'the stage is that size',
 'unknown':()=>'another rule',
};
/** One sentence for a `blockedBy` list, for the host to show next to the window that was refused. */
export const sentence=blockedBy=>blockedBy?.length?`Linked windows cannot take that place: ${blockedBy.map(item=>(SENTENCE[item.kind]??SENTENCE.unknown)(item)).join('; ')}.`:'Linked windows cannot take that place.';
const rules=(component,refs,ids,limits,pins,extra)=>{
 const list=[],table={links:component.links,ids,limit:(index,name)=>limits[index].raw[name]};
 component.links.forEach((link,li)=>{
  const seq=link.order==='physical'&&component.direction==='rtl'?[...link.members].reverse():link.members;
  const at=id=>refs[ids.indexOf(id)];
  for(let i=0;i<seq.length-1;i+=1){
   const rule=(link.axis==='x'?rightOf:below)(at(seq[i+1]),at(seq[i]),{gap:link.gap,name:`gap|${li}|${i}`});
   list.push(rule);
  }
  const items=link.members.map(at);
  if(link.size==='width'||link.size==='both')list.push(equalWidth(items,{name:`size|${li}`}));
  if(link.size==='height'||link.size==='both')list.push(equalHeight(items,{name:`size|${li}|h`}));
  const edge=link.axis==='x'?{start:alignTop,center:alignCenterY,end:alignBottom}[link.align]:{start:alignLeft,center:alignCenterX,end:alignRight}[link.align];
  list.push(edge(items,{name:`align|${li}`}));
  if(link.span?.length){
   const last=at(link.members.at(-1)),first=at(link.span[0]),end=at(link.span.at(-1));
   const [lo,hi]=link.axis==='x'?[alignTop,alignBottom]:[alignLeft,alignRight];
   list.push(lo([last,first],{name:`span|${li}`}),hi([last,end],{name:`span|${li}`}));
  }
 });
 ids.forEach((id,index)=>{
  const ref=refs[index],lim=limits[index];
  for(const {key,dimension,kind,value} of lim.bounds)list.push((kind==='atLeast'?atLeast:atMost)(ref[dimension],value,{name:`limit|${index}|${key}`}));
  if(lim.aspect){
   if(lim.aspect.exact!==undefined)list.push(aspectRatio(ref,lim.aspect.exact,{name:`aspect|${index}`}));
   else{
    if(Number.isFinite(lim.aspect.min))list.push(atLeast(ref.width,ref.height.times(lim.aspect.min),{name:`aspect|${index}`}));
    if(Number.isFinite(lim.aspect.max))list.push(atMost(ref.width,ref.height.times(lim.aspect.max),{name:`aspect|${index}`}));
   }
  }
 });
 for(const [id,value] of Object.entries(pins)){
  const index=ids.indexOf(id);
  for(const key of Object.keys(value))list.push(equal(refs[index][key],value[key],{name:key==='width'&&extra.stepPins?.has(id)?`step|${index}|w`:key==='height'&&extra.stepPins?.has(id)?`step|${index}|h`:`pin|${index}|${key}`}));
 }
 return {list,table};
};
// The hot path: the same rules as `rules()` below, written as the layout's own serialized rows and solved once, without
// building a live layout (which solves three times and clones its state). Anything it cannot answer (a conflict, a limit) is
// asked again of the live layout, whose explanation names what blocks. `tests/window-algebra-solve.test.mjs` holds the two
// paths to the same answers.
const EDGES={x:[['x',1]],y:[['y',1]],left:[['x',1]],right:[['x',1],['width',1]],top:[['y',1]],bottom:[['y',1],['height',1]],centerX:[['x',1],['width',.5]],centerY:[['y',1],['height',.5]],width:[['width',1]],height:[['height',1]]};
const term=(names,i,edge,gap=0)=>({constant:gap,terms:Object.fromEntries(EDGES[edge].map(([k,n])=>[`${names[i]}.${k}`,n]))});
const num=value=>({constant:value,terms:{}});
const rawRules=(component,names,ids,limits,pins,extra)=>{
 const list=[];
 const put=(type,expressions,name)=>list.push({type,expressions,strength:'required',weight:1,name});
 component.links.forEach((link,li)=>{
  const seq=link.order==='physical'&&component.direction==='rtl'?[...link.members].reverse():link.members;
  const at=id=>ids.indexOf(id);
  for(let i=0;i<seq.length-1;i+=1)put('equal',link.axis==='x'?[term(names,at(seq[i+1]),'left'),term(names,at(seq[i]),'right',link.gap)]:[term(names,at(seq[i+1]),'top'),term(names,at(seq[i]),'bottom',link.gap)],`gap|${li}|${i}`);
  const items=link.members.map(at);
  if(link.size==='width'||link.size==='both')put('share',items.map(i=>term(names,i,'width')),`size|${li}`);
  if(link.size==='height'||link.size==='both')put('share',items.map(i=>term(names,i,'height')),`size|${li}|h`);
  const edge=link.axis==='x'?{start:'top',center:'centerY',end:'bottom'}[link.align]:{start:'left',center:'centerX',end:'right'}[link.align];
  put('share',items.map(i=>term(names,i,edge)),`align|${li}`);
  if(link.span?.length){
   const last=at(link.members.at(-1)),first=at(link.span[0]),end=at(link.span.at(-1));
   const [lo,hi]=link.axis==='x'?['top','bottom']:['left','right'];
   put('share',[term(names,last,lo),term(names,first,lo)],`span|${li}`);put('share',[term(names,last,hi),term(names,end,hi)],`span|${li}`);
  }
 });
 ids.forEach((id,index)=>{
  const lim=limits[index];
  for(const {key,dimension,kind,value} of lim.bounds)put(kind==='atLeast'?'atLeast':'atMost',[term(names,index,dimension),num(value)],`limit|${index}|${key}`);
  if(lim.aspect){
   const ratio=r=>({constant:0,terms:{[`${names[index]}.height`]:r}});
   if(lim.aspect.exact!==undefined)put('equal',[term(names,index,'width'),ratio(lim.aspect.exact)],`aspect|${index}`);
   else{
    if(Number.isFinite(lim.aspect.min))put('atLeast',[term(names,index,'width'),ratio(lim.aspect.min)],`aspect|${index}`);
    if(Number.isFinite(lim.aspect.max))put('atMost',[term(names,index,'width'),ratio(lim.aspect.max)],`aspect|${index}`);
   }
  }
 });
 for(const [id,value] of Object.entries(pins)){
  const index=ids.indexOf(id);
  for(const key of Object.keys(value))put('equal',[term(names,index,key),num(value[key])],key==='width'&&extra.stepPins?.has(id)?`step|${index}|w`:key==='height'&&extra.stepPins?.has(id)?`step|${index}|h`:`pin|${index}|${key}`);
 }
 return list;
};
const run=(component,state,region,request)=>{
 const ids=component.members;
 const rects=ids.map(id=>request.start?.[id]??pick(state.windows[id].placement));
 const asks=[...rects,...Object.values(request.pin??{}).map(r=>({x:r.x??0,y:r.y??0,width:r.width??0,height:r.height??0})),...(request.edit?[{x:request.edit.patch.x??0,y:request.edit.patch.y??0,width:request.edit.patch.width??0,height:request.edit.patch.height??0}]:[])];
 // The container. A layout is at most 10000 units a side: a larger or unbounded stage is cut to a window of that size around
 // the edit (or the windows themselves), which only matters for windows thousands of units away from the edited one.
 const anchor=asks[asks.length-1],cx=anchor.x+anchor.width/2,cy=anchor.y+anchor.height/2;
 const SPAN=10000;
 const around=(low,size,center)=>{
  const start=Math.min(Math.max(center-SPAN/2,low),low+size-SPAN);
  return size>SPAN?{start,size:SPAN}:{start:low,size};
 };
 let frame;
 if(region){
  const fx=around(region.x,region.width,cx),fy=around(region.y,region.height,cy);
  frame={x:fx.start,y:fy.start,width:fx.size,height:fy.size};
 }else frame={x:cx-SPAN/2,y:cy-SPAN/2,width:SPAN,height:SPAN};
 const names=ids.map((_,i)=>`w${i}`);
 const inside=(v,low,size,extent)=>Math.min(Math.max(v,low),low+Math.max(0,size-extent));
 const objects=Object.fromEntries(ids.map((id,i)=>[names[i],{x:inside(rects[i].x,frame.x,frame.width,rects[i].width)-frame.x,y:inside(rects[i].y,frame.y,frame.height,rects[i].height)-frame.y,width:Math.min(rects[i].width,frame.width),height:Math.min(rects[i].height,frame.height)}]));
 const limits=ids.map(id=>{const raw=state.windows[id].constraints??{};return {...limitsOf(raw),raw};});
 const shift=(r)=>r&&{...(r.x===undefined?{}:{x:r.x-frame.x}),...(r.y===undefined?{}:{y:r.y-frame.y}),...(r.width===undefined?{}:{width:r.width}),...(r.height===undefined?{}:{height:r.height})};
 const pins=Object.fromEntries(Object.entries(request.pin??{}).map(([id,r])=>[id,shift(r)]));
 let result;
 const fast=extra=>{
  const merged={...pins};
  for(const [id,v] of Object.entries(extra.pins??{}))merged[id]={...(merged[id]??{}),...v};
  const state={version:2,kind:'layout',width:frame.width,height:frame.height,inset:0,minSize:MIN_SIZE,nodes:names.map(n=>({id:n,...objects[n]})),rules:rawRules(component,names,ids,limits,merged,{stepPins:new Set(Object.keys(extra.pins??{}))})};
  const rows=[];
  if(request.edit){
   const {id,patch,preserve}=request.edit,n=names[ids.indexOf(id)],start=objects[n],shifted=shift(patch);
   for(const key of Object.keys(shifted))rows.push([{constant:0,terms:{[`${n}.${key}`]:1}},shifted[key],'strong']);
   for(const anchor of preserve??[]){
    const spec=EDGES[anchor],value=spec.reduce((v,[k,c])=>v+c*start[k],0);
    rows.push([{constant:0,terms:Object.fromEntries(spec.map(([k,c])=>[`${n}.${k}`,c]))},value,'intent']);
   }
  }
  try{
   const solved=solveModel(state,rows.length?rows:undefined);
   return {ok:true,values:Object.fromEntries(solved.nodes.map(({id,...box})=>[id,box]))};
  }catch{return null;}
 };
 const attempt=extra=>{
  if(!request.slow){const quick=fast(extra);if(quick)return quick;}
  const layout=createLayout({bounds:{width:frame.width,height:frame.height},objects,inset:0,minSize:MIN_SIZE});
  const refs=names.map(n=>layout.refs[n]);
  const merged={...pins};
  for(const [id,v] of Object.entries(extra.pins??{}))merged[id]={...(merged[id]??{}),...v};
  const {list,table}=rules(component,refs,ids,limits,merged,{stepPins:new Set(Object.keys(extra.pins??{}))});
  for(let i=0;i<list.length;i+=48){
   const added=layout.add(...list.slice(i,i+48));
   if(!added.ok)return {ok:false,layout,added,table};
  }
  if(request.edit){
   const {id,patch,preserve}=request.edit,n=names[ids.indexOf(id)];
   const edit=layout.edit(n,shift(patch),preserve?.length?{preserve}:undefined);
   if(!edit.ok)return {ok:false,layout,added:edit,table};
  }
  return {ok:true,layout,table};
 };
 let extra={};
 for(let pass=0;pass<=ids.length;pass+=1){
  const out=attempt(extra);
  if(!out.ok){result=refuse(out,component,frame,ids,region);break;}
  const solvedValues=out.values??out.layout.values;
  const values=Object.fromEntries(ids.map((id,i)=>{const v=solvedValues[names[i]];return [id,{x:round(v.x+frame.x),y:round(v.y+frame.y),width:round(v.width),height:round(v.height)}];}));
  // Size increments are not affine: round a size onto its grid and solve again with that size required.
  const off=ids.filter((id,i)=>['width','height'].some(d=>limits[i].steps[d]&&!onGrid(values[id][d],limits[i].steps[d])));
  if(!off.length){result={ok:true,rects:Object.freeze(Object.fromEntries(Object.entries(values).map(([id,r])=>[id,Object.freeze(r)])))};break;}
  if(pass===ids.length){result={ok:false,failure:failure('infeasible','A size increment cannot hold with the linked sizes',{blockedBy:off.map(id=>({kind:'native-limit',window:id,limit:'sizeIncrement'}))}),blockedBy:off.map(id=>({kind:'native-limit',window:id,limit:'sizeIncrement'}))};break;}
  extra={pins:{...(extra.pins??{})}};
  for(const id of off){
   const i=ids.indexOf(id),c=limits[i].raw;
   const entry={...(extra.pins[id]??{})};
   for(const d of ['width','height']){
    const step=limits[i].steps[d];if(!step)continue;
    const min=Number.isFinite(c[d==='width'?'minWidth':'minHeight'])?c[d==='width'?'minWidth':'minHeight']:0,max=Number.isFinite(c[d==='width'?'maxWidth':'maxHeight'])?c[d==='width'?'maxWidth':'maxHeight']:Infinity;
    entry[d]=snap(values[id][d],step,min,max);
   }
   extra.pins[id]=entry;
  }
 }
 return result;
};
const refuse=(out,component,frame,ids,region)=>{
 const added=out.added,table=out.table;
 if(added.reason==='limit-exceeded')return {ok:false,failure:failure('limit-exceeded',added.message,{members:ids.length}),blockedBy:[]};
 let blockedBy=[];
 try{
  const why=out.layout.explainConflict?.();
  if(why){
   const raw=why.rules.filter(r=>r.name).map(r=>describe(table,r.name)),merged=[];
   for(const item of raw){
    const same=merged.find(m=>m.kind===item.kind&&m.window===item.window&&m.link===item.link&&m.limit===item.limit&&JSON.stringify(m.between)===JSON.stringify(item.between));
    if(same&&item.fields)same.fields=[...new Set([...same.fields,...item.fields])];else if(!same)merged.push(item);
   }
   blockedBy=merged;
   if(why.bounds.some(b=>b.kind==='container'))blockedBy.push({kind:'stage',...(region?{width:region.width,height:region.height}:{})});
  }
 }catch{}
 return {ok:false,failure:failure('infeasible',sentence(blockedBy),{blockedBy}),blockedBy};
};
let solves=0;
const memo=new Map();
const LIMIT=96;
const keyOf=(component,state,region,request)=>JSON.stringify([component.links.map(l=>[l.id,l.members,l.axis,l.order,l.gap,l.size,l.align,l.span]),component.direction,region,component.members.map(id=>{const w=state.windows[id];return [id,w.placement.x,w.placement.y,w.placement.width,w.placement.height,w.constraints??null];}),request.edit??null,request.pin??null,request.start??null,request.slow===true]);
/** Solve one component. `request` is `{ edit?: { id, patch, preserve }, pin?: { [id]: partialRect }, start?: { [id]: rect } }`.
 * Returns `{ ok: true, rects }` (every member's accepted rectangle) or `{ ok: false, failure, blockedBy }`. Memoized: a pointer move asks the same question many times. */
export const solve=(component,state,region,request={})=>{
 const key=keyOf(component,state,region,request);
 let hit=memo.get(key);
 if(hit){memo.delete(key);memo.set(key,hit);return hit;}
 solves+=1;
 try{hit=run(component,state,region,request);}
 catch(error){hit={ok:false,failure:failure("solver-threw",String(error?.message??error)),blockedBy:[]};}
 memo.set(key,hit);
 if(memo.size>LIMIT)memo.delete(memo.keys().next().value);
 return hit;
};
export const clearSolveCache=()=>memo.clear();
/** How many layouts have been solved (not memo hits) since the module loaded: for tests and measurement. */
export const solveCount=()=>solves;
/** `null`, or the failed solve, when the links of `component` contradict each other whatever the windows are (stand-in windows, no stage, no limits). */
export const contradiction=component=>{
 const windows=Object.fromEntries(component.members.map((id,i)=>[id,{placement:{x:i*200,y:0,width:100,height:100},constraints:{}}]));
 const out=solve({...component,direction:'ltr'},{windows},null,{});
 return !out.ok&&out.failure.reason==='infeasible'?out:null;
};
/** `null`, or an `infeasible` refusal naming what blocks, when the enabled links in `list` contradict each other whatever the windows are. */
export const contradicts=list=>{
 const enabled=list.filter(l=>l.enabled),seen=new Set();
 for(const link of enabled){
  if(seen.has(link.id))continue;
  const comp=componentOf(enabled,link.members[0]);
  comp.links.forEach(l=>seen.add(l.id));
  const out=contradiction(comp);
  if(out)return failure('infeasible',out.failure.message,{blockedBy:out.blockedBy,links:comp.links.map(l=>l.id)});
 }
 return null;
};
setJudge(contradicts);
