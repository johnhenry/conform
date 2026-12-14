// Composition variants across aspect ratios and content changes (constrain#35).
//
// A variant is a named arrangement with a condition on external metrics (output size, aspect, content counts). The selector looks only at
// those metrics, before any solving: it picks the best matching variant, keeps the current one while it still matches within a hysteresis
// margin, breaks ties by priority and then declaration order, and explains every choice. A variant scene solves the chosen variant from the
// ORIGINAL measurements every time, so repeated resizing never accumulates transforms, and a switch that fails changes nothing.
// Conditions are plain data (`{ aspect: { gte: 1 } }`, `all`, `any`, `not`) and may also be functions, which are not portable.
import {createScene,failure,caught,categoryOf} from './ecmanim-scene.mjs';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const isRect=r=>r&&typeof r==='object'&&['x','y','width','height'].every(k=>finite(r[k]));
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
const OPS=['gt','gte','lt','lte','eq'];
const ORIENTATIONS=['landscape','portrait','square'];
const SQUARE=0.02;

/** The metrics the conditions can read: `width`, `height`, `aspect` (width / height), `orientation`, plus any numbers you pass. */
export const readMetrics=raw=>{
 if(!raw||typeof raw!=='object')bad('invalid-input','Metrics must be an object');
 const m={...raw};
 if(m.width!==undefined&&!(finite(m.width)&&m.width>0))bad('invalid-input','width must be a positive finite number');
 if(m.height!==undefined&&!(finite(m.height)&&m.height>0))bad('invalid-input','height must be a positive finite number');
 if(m.aspect===undefined&&m.width!==undefined&&m.height!==undefined)m.aspect=m.width/m.height;
 if(m.orientation===undefined&&m.aspect!==undefined)m.orientation=Math.abs(m.aspect-1)<=SQUARE?'square':m.aspect>1?'landscape':'portrait';
 return m;
};

// A condition compiles to a list of comparisons so that the same condition can be evaluated strictly and relaxed by a margin.
const compile=(when,path='when')=>{
 if(typeof when==='function')return {portable:false,fn:when};
 const walk=(node,at)=>{
  if(!node||typeof node!=='object'||Array.isArray(node))bad('invalid-input',`${at} must be a condition object or a function`);
  const keys=Object.keys(node);
  if(keys.length===1&&['all','any'].includes(keys[0])){
   if(!Array.isArray(node[keys[0]])||!node[keys[0]].length)bad('invalid-input',`${at}.${keys[0]} needs a non-empty list`);
   return {op:keys[0],items:node[keys[0]].map((n,i)=>walk(n,`${at}.${keys[0]}[${i}]`))};
  }
  if(keys.length===1&&keys[0]==='not')return {op:'not',item:walk(node.not,`${at}.not`)};
  const parts=[];
  if(node.metric!==undefined){
   if(typeof node.metric!=='string')bad('invalid-input',`${at}.metric must be a name`);
   for(const k of Object.keys(node)){if(k==='metric')continue;if(!OPS.includes(k)||!finite(node[k]))bad('invalid-input',`${at}.${k} must be one of ${OPS.join(', ')} with a number`);parts.push({op:k,metric:node.metric,value:node[k]});}
  }else for(const [metric,spec] of Object.entries(node)){
   if(metric==='orientation'&&typeof spec==='string'){
    if(!ORIENTATIONS.includes(spec))bad('invalid-input',`${at}.orientation accepts ${ORIENTATIONS.join(', ')}`);
    parts.push({op:'is',metric,value:spec});continue;
   }
   const tests=typeof spec==='number'?{eq:spec}:spec;
   if(!tests||typeof tests!=='object'||!Object.keys(tests).length||Object.entries(tests).some(([k,v])=>!OPS.includes(k)||!finite(v)))bad('invalid-input',`${at}.${metric} needs a number or { ${OPS.join(', ')} }`);
   for(const [k,v] of Object.entries(tests))parts.push({op:k,metric,value:v});
  }
  if(!parts.length)bad('invalid-input',`${at} has no comparison`);
  return {op:'all',items:parts};
 };
 return {portable:true,tree:walk(when,path)};
};
const compare=(leaf,metrics,margin,explain)=>{
 const x=metrics[leaf.metric];
 if(leaf.op==='is'){const ok=x===leaf.value;explain.push({metric:leaf.metric,op:'is',value:leaf.value,actual:x??null,ok});return ok;}
 if(!finite(x)){explain.push({metric:leaf.metric,op:leaf.op,value:leaf.value,actual:null,ok:false,missing:true});return false;}
 const tol=margin*Math.abs(leaf.value);let ok;
 if(leaf.op==='gte')ok=x>=leaf.value-tol;else if(leaf.op==='gt')ok=margin?x>leaf.value-tol:x>leaf.value;
 else if(leaf.op==='lte')ok=x<=leaf.value+tol;else if(leaf.op==='lt')ok=margin?x<leaf.value+tol:x<leaf.value;
 else ok=margin?Math.abs(x-leaf.value)<=tol:x===leaf.value;
 explain.push({metric:leaf.metric,op:leaf.op,value:leaf.value,actual:x,ok});
 return ok;
};
const run=(node,metrics,margin,explain)=>{
 if(node.op==='all'){let ok=true;for(const i of node.items)if(!run(i,metrics,margin,explain))ok=false;return ok;}
 if(node.op==='any'){let ok=false;for(const i of node.items)if(run(i,metrics,margin,explain))ok=true;return ok;}
 if(node.op==='not'){const sub=[];const r=run(node.item,metrics,0,sub);explain.push(...sub);return !r;}
 return compare(node,metrics,margin,explain);
};

/** Choose among declared variants from external metrics, before any solving.
 * `variants: [{ id, when, priority? }]` (`when` is data or a function), `fallback` (`'original'`, a variant id or `'reject'`), `hysteresis` (relative margin, default 0).
 * Rules: a variant that matches strictly is a candidate. The current variant stays while it still matches within the margin, unless a strictly
 * higher priority variant matches strictly. Ties go to the higher priority, then to the earlier declaration. `select` commits, `peek` does not.
 * @example const selector=createVariantSelector({variants:[{id:'wide',when:{aspect:{gte:1}}},{id:'tall',when:{aspect:{lt:1}}}],hysteresis:.05});
 */
export const createVariantSelector=(options={})=>{
 const {variants=[],fallback='original',hysteresis=0}=options;
 if(!Array.isArray(variants))bad('invalid-input','variants must be an array');
 if(!finite(hysteresis)||hysteresis<0||hysteresis>=1)bad('invalid-input','hysteresis is a relative margin from 0 up to (not including) 1');
 const list=variants.map((v,i)=>{
  if(!v||typeof v.id!=='string'||!v.id||v.id==='original')bad('invalid-input','Each variant needs a string id other than "original"');
  if(v.priority!==undefined&&!finite(v.priority))bad('invalid-input',`${v.id}: priority must be a number`);
  return {id:v.id,order:i,priority:v.priority??0,...compile(v.when,`${v.id}.when`)};
 });
 if(new Set(list.map(v=>v.id)).size!==list.length)bad('invalid-input','Duplicate variant id');
 if(fallback!=='original'&&fallback!=='reject'&&!list.some(v=>v.id===fallback))bad('invalid-input','fallback is "original", "reject" or a variant id');
 let active=null,forced=null;
 const test=(v,metrics,margin)=>{
  const why=[];
  let ok;
  if(v.fn){try{ok=!!v.fn(metrics);}catch(error){bad('solver-threw',`The condition of ${v.id} threw: ${error?.message}`,{id:v.id});}}
  else ok=run(v.tree,metrics,margin,why);
  return {ok,why};
 };
 const decide=raw=>{
  const metrics=readMetrics(raw),previous=active;
  if(forced){return {selected:forced,basis:'manual',previous,metrics,matches:[],note:`Manual override: ${forced}`};}
  const matches=list.map(v=>{const strict=test(v,metrics,0),relaxed=hysteresis&&previous===v.id?test(v,metrics,hysteresis):strict;
   return {id:v.id,priority:v.priority,strict:strict.ok,relaxed:relaxed.ok,why:strict.why,portable:!v.fn};});
  const strictList=matches.filter(m=>m.strict).sort((a,b)=>(b.priority-a.priority)||(list.find(v=>v.id===a.id).order-list.find(v=>v.id===b.id).order));
  const cur=previous&&matches.find(m=>m.id===previous);
  const curPriority=cur?cur.priority:-Infinity;
  if(cur&&(cur.strict||cur.relaxed)&&!strictList.some(m=>m.priority>curPriority))
   return {selected:previous,basis:cur.strict?'matched':'held',previous,metrics,matches,...(cur.strict?{}:{note:`${previous} no longer matches exactly but is inside the ${hysteresis} hysteresis margin`})};
  if(strictList.length){
   const best=strictList[0],ties=strictList.filter(m=>m.priority===best.priority).map(m=>m.id);
   return {selected:best.id,basis:'matched',previous,metrics,matches,...(ties.length>1?{note:`Tie between ${ties.join(', ')} broken by declaration order`}:{})};
  }
  if(fallback==='reject')return {selected:null,basis:'no-match',previous,metrics,matches,note:'No variant matches and the fallback is reject'};
  return {selected:fallback,basis:'fallback',previous,metrics,matches,note:fallback==='original'?'No variant matches: the original layout is used':`No variant matches: ${fallback} is the fallback`};
 };
 return {
  get active(){return active;},
  /** The forced variant, or null. */
  get overridden(){return forced;},
  get ids(){return list.map(v=>v.id);},
  /** The decision for these metrics without changing the selector. */
  peek:metrics=>{try{const d=decide(metrics);return d.selected===null?{ok:false,...failure('no-match',d.note,{matches:d.matches}),decision:d}:{ok:true,...d};}catch(error){return caught(error);}},
  /** Commit a decision returned by `peek`. */
  commit:d=>{if(d?.ok&&d.selected!==undefined)active=d.selected;return active;},
  select(metrics){const r=this.peek(metrics);if(r.ok)active=r.selected;return r;},
  /** Force a variant (`null` releases the override). */
  override:id=>{if(id!==null&&id!=='original'&&!list.some(v=>v.id===id))return failure('unknown-target',`Unknown variant ${id}`,{id});forced=id;return {ok:true,override:forced};},
  reset:()=>{active=null;forced=null;},
  portable:()=>list.every(v=>v.portable)
 };
};

const band=(frame,side,size)=>{
 const {x,y,width,height}=frame;
 return side==='bottom'?{x,y,width,height:size}:side==='top'?{x,y:y+height-size,width,height:size}:side==='left'?{x,y,width:size,height}:{x:x+width-size,y,width:size,height};
};
const shrink=(safe,side,size)=>{
 const {x,y,width,height}=safe;
 return side==='bottom'?{x,y:y+size,width,height:height-size}:side==='top'?{x,y,width,height:height-size}:side==='left'?{x:x+size,y,width:width-size,height}:{x,y,width:width-size,height};
};

/** Solve one composition in several output formats from a single source. Every solve starts from the original measurements.
 * Options: `frame`, `safe`, `space`, `items` (the originals), `rules` (the original layout), `variants` (`{ id, when, priority?, frame?, safe?, rules, band?, reflow? }`),
 * `fallback`, `hysteresis`, `allowReflow` (default false: a `reflow` fallback measurement is used only when you opt in).
 * `band: { side, size, ids }` reserves a caption band: those items are centered in it and the rest solve in what remains.
 * @example const vs=createVariantScene({frame,items,variants:[{id:'beside',when:{aspect:{gte:1}},rules:s=>rightOf(s.ref('B'),s.ref('A'),{gap:.2})}]}); vs.update({width:1920,height:1080});
 */
export const createVariantScene=(options={})=>{
 const {frame,safe=frame,space,items,rules,variants=[],fallback='original',hysteresis=0,allowReflow=false}=options;
 if(!isRect(frame)||!Array.isArray(items))bad('invalid-input','A variant scene needs a frame and items');
 const selector=createVariantSelector({variants,fallback,hysteresis});
 const byId=new Map(variants.map(v=>[v.id,v]));
 let content=items.map(i=>({...i,...(i.rect?{rect:copy(i.rect)}:{})}));
 let current=null;
 const asList=g=>g===undefined||g===null?[]:Array.isArray(g)?g:[g];
 const solveFormat=(id,metrics)=>{
  const v=id==='original'?{id,frame,safe,rules}:byId.get(id);
  if(!v)return failure('unknown-target',`Unknown variant ${id}`,{id});
  const f=v.frame??frame,sf=v.safe??(v.frame?f:safe);
  const bandSpec=v.band,bandIds=new Set(bandSpec?.ids??[]);
  let area=sf,region=null;
  if(bandSpec){
   if(!['top','bottom','left','right'].includes(bandSpec.side)||!finite(bandSpec.size)||bandSpec.size<=0)return failure('invalid-input','band needs a side and a positive size');
   region=band(sf,bandSpec.side,bandSpec.size);area=shrink(sf,bandSpec.side,bandSpec.size);
   if(area.width<=0||area.height<=0)return failure('infeasible',`The ${bandSpec.side} band leaves no room`,{id,band:region});
  }
  const fixedBand={};
  const entries=content.map(i=>{
   let rect=i.rect;
   if(v.reflow?.[i.id]&&allowReflow)rect=copy(v.reflow[i.id]);
   if(bandIds.has(i.id)){
    if(rect.width>region.width+1e-9||rect.height>region.height+1e-9)return {fail:failure('infeasible',`${i.id} does not fit the ${bandSpec.side} band`,{id,ids:[i.id],requested:{width:rect.width,height:rect.height},available:{width:region.width,height:region.height},...(v.reflow?.[i.id]&&!allowReflow?{reflowAvailable:true}:{})})};
    const placed={x:region.x+(region.width-rect.width)/2,y:region.y+(region.height-rect.height)/2,width:rect.width,height:rect.height};
    fixedBand[i.id]=placed;
    return {...i,rect:placed,movable:false};
   }
   return {...i,rect};
  });
  const failed=entries.find(e=>e.fail);if(failed)return failed.fail;
  let scene;
  try{scene=createScene({frame:f,safe:area,space,items:entries});}
  catch(error){const r=caught(error);return r.reason==='infeasible'&&v.reflow&&!allowReflow?{...r,detail:{...r.detail,reflowAvailable:true}}:r;}
  const built=(id==='original'?rules:v.rules);
  if(built){
   let groups;
   try{groups=asList(built(scene,metrics));}catch(error){return caught(error);}
   const r=scene.add(...groups);
   if(!r.ok)return {...r,detail:{...r.detail,variant:id}};
  }
  return {ok:true,variant:id,scene,rects:{...scene.rects,...fixedBand},frame:copy(f),safe:copy(area),...(region?{band:region}:{})};
 };
 const present=(solved,decision,extra)=>{const {scene,...rest}=solved;return {...rest,decision,switched:decision.previous!==undefined&&decision.previous!==solved.variant&&decision.previous!==null,previous:decision.previous,...extra};};
 const api={
  get variant(){return current?.variant??null;},
  get rects(){return current?{...current.rects}:{};},
  get selector(){return selector;},
  /** Select from the metrics, then solve that variant from the originals. A failed switch leaves the previous state and selection untouched. */
  update(metrics){
   const decision=selector.peek(metrics);
   if(!decision.ok){return {...decision,retained:current?{variant:current.variant,rects:{...current.rects}}:null};}
   const solved=solveFormat(decision.selected,decision.metrics);
   if(!solved.ok)return {...solved,decision,retained:current?{variant:current.variant,rects:{...current.rects}}:null};
   selector.commit(decision);current={...solved,metrics:decision.metrics};
   return {...present(solved,decision),outcome:decision.previous===decision.selected||decision.previous==null?'resolved':'switched'};
  },
  /** An independent solve for the same metrics: no history, no selection state. A switch must equal it. */
  fresh(metrics){
   const fresh=createVariantScene(options);fresh.replaceContent(content);
   return fresh.update(metrics);
  },
  /** Replace measurements (translated or changed content) and re-solve the current format. All or nothing. */
  replaceContent(next){
   try{
    if(!Array.isArray(next))bad('invalid-input','replaceContent needs a list of { id, rect }');
    next.forEach((n,i)=>{if(!n||typeof n.id!=='string'||!isRect(n.rect))bad('invalid-input',`replaceContent[${i}] needs an id and a finite rectangle`,{index:i});});
    const merged=content.map(i=>{const n=next.find(x=>x.id===i.id);return n?{...i,...n,rect:copy(n.rect)}:i;});
    for(const n of next)if(!content.some(i=>i.id===n.id))merged.push({...n,rect:copy(n.rect)});
    const before=content;content=merged;
    if(!current)return {ok:true,outcome:'unchanged'};
    const solved=solveFormat(current.variant,current.metrics);
    if(!solved.ok){content=before;return {...solved,retained:{variant:current.variant,rects:{...current.rects}}};}
    current={...solved,metrics:current.metrics};
    return {ok:true,outcome:'resolved',variant:solved.variant,rects:{...solved.rects}};
   }catch(error){return caught(error);}
  },
  /** Force a variant now, or release with null. A variant that fails to solve is refused and the override is not set. */
  override(id){
   if(id===null){selector.override(null);return current?api.update(current.metrics):{ok:true,outcome:'unchanged'};}
   const was=selector.overridden,r=selector.override(id);if(!r.ok)return r;
   const solved=solveFormat(id,current?.metrics??{});
   if(!solved.ok){selector.override(was);return {...solved,retained:current?{variant:current.variant,rects:{...current.rects}}:null};}
   current={...solved,metrics:current?.metrics??{}};
   const prev=selector.active;selector.commit({ok:true,selected:id});
   return {ok:true,outcome:'switched',variant:id,previous:prev,rects:{...solved.rects},decision:{selected:id,basis:'manual'}};
  }
 };
 return api;
};
