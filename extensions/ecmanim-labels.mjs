// Crowded labels and leader lines with minimal displacement (constrain#34).
//
// A single column keeps a required order, a gap and the safe region as ordinary affine rules and pulls each label
// toward its anchor with soft rules, so the solver returns the least total movement. Several sides, obstacles and
// flexible order are finite choices: each side assignment is a candidate, solved with `placeAround` (constrain#33),
// then scored on movement, previous placement, leader length and crossings. Leader routing is a small dedicated step
// after solving. Crossings that remain are reported, not claimed away.
import {atLeast} from '../model/index.mjs';
import {placeAround} from './ecmanim-placement.mjs';
import {rectOf} from './ecmanim-anchors.mjs';
import {failure,caught,categoryOf,DEFAULT_SPACE} from './ecmanim-scene.mjs';

const SIDES=['left','right','above','below'];
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const copy=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
const bad=(reason,message,detail)=>{throw Object.assign(new TypeError(message),{reason,category:categoryOf(reason),...(detail===undefined?{}:{detail})});};
const DEFAULT_WEIGHTS=Object.freeze({movement:1,previous:.25,leader:.1,crossing:5,sideChange:.5,overlap:1000});

const normalizeLabel=raw=>{
 if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||!raw.id)bad('invalid-input','A label needs a string id');
 const rect=rectOf(raw.rect);
 if(!rect)bad('invalid-input',`${raw.id} has no usable rectangle`,{ids:[raw.id]});
 if(!finite(raw.anchor?.x)||!finite(raw.anchor?.y))bad('invalid-input',`${raw.id} needs a finite anchor point`,{ids:[raw.id]});
 if(raw.side!==undefined&&!SIDES.includes(raw.side))bad('invalid-input',`${raw.id}: side accepts ${SIDES.join(', ')}`,{ids:[raw.id]});
 const {id,rect:_r,anchor,side,leader,...rest}=raw;
 return {id,rect:copy(rect),anchor:{x:anchor.x,y:anchor.y},side,leader:leader===false?'hidden':'shown',extras:rest,space:raw.space};
};
const centerFor=(label,side,offset)=>{
 const {width:w,height:h}=label.rect,a=label.anchor;
 return side==='right'?{x:a.x+offset+w/2,y:a.y}:side==='left'?{x:a.x-offset-w/2,y:a.y}:side==='above'?{x:a.x,y:a.y+offset+h/2}:{x:a.x,y:a.y-offset-h/2};
};
const l1=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const strictOverlap=(a,b)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1e-9&&Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1e-9;
const pairsOf=(rects,ids)=>{const out=[];for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)if(strictOverlap(rects[ids[i]],rects[ids[j]]))out.push([ids[i],ids[j]]);return out;};

// --- leader geometry -------------------------------------------------------
const orient=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const crosses=(a,b,c,d)=>{const e=1e-9,o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);return ((o1>e&&o2<-e)||(o1<-e&&o2>e))&&((o3>e&&o4<-e)||(o3<-e&&o4>e));};
const hitsRect=(a,b,r)=>{ // Liang-Barsky against the open interior
 const e=1e-9,x0=r.x+e,x1=r.x+r.width-e,y0=r.y+e,y1=r.y+r.height-e;
 if(x1<=x0||y1<=y0)return false;
 let t0=0,t1=1;const dx=b.x-a.x,dy=b.y-a.y;
 for(const [p,q] of [[-dx,a.x-x0],[dx,x1-a.x],[-dy,a.y-y0],[dy,y1-a.y]]){
  if(Math.abs(p)<1e-12){if(q<0)return false;continue;}
  const t=q/p;
  if(p<0){if(t>t1)return false;if(t>t0)t0=t;}else{if(t<t0)return false;if(t<t1)t1=t;}
 }
 return t1-t0>1e-9;
};
const attachPoints=(rect,anchor)=>{
 const cx=Math.min(Math.max(anchor.x,rect.x),rect.x+rect.width),cy=Math.min(Math.max(anchor.y,rect.y),rect.y+rect.height);
 let closest={x:cx,y:cy};
 if(cx===anchor.x&&cy===anchor.y){ // anchor inside the label: leave through the nearest edge
  const d=[[anchor.x-rect.x,{x:rect.x,y:anchor.y}],[rect.x+rect.width-anchor.x,{x:rect.x+rect.width,y:anchor.y}],[anchor.y-rect.y,{x:anchor.x,y:rect.y}],[rect.y+rect.height-anchor.y,{x:anchor.x,y:rect.y+rect.height}]].sort((p,q)=>p[0]-q[0])[0];
  closest=d[1];
 }
 return [closest,{x:rect.x,y:rect.y+rect.height/2},{x:rect.x+rect.width,y:rect.y+rect.height/2},{x:rect.x+rect.width/2,y:rect.y+rect.height},{x:rect.x+rect.width/2,y:rect.y}];
};
const routeLeaders=(labels,rects,order,obstacles,minLength)=>{
 const routed=[];
 for(const id of order){
  const label=labels.get(id);
  if(label.leader==='removed')continue;
  let best;
  for(const to of attachPoints(rects[id],label.anchor)){
   const len=Math.hypot(to.x-label.anchor.x,to.y-label.anchor.y);
   let cost=len;
   for(const other of order)if(other!==id&&hitsRect(label.anchor,to,rects[other]))cost+=100;
   for(const o of obstacles)if(hitsRect(label.anchor,to,o.rect))cost+=50;
   for(const r of routed)if(r.visible&&crosses(label.anchor,to,r.from,r.to))cost+=20;
   if(!best||cost<best.cost-1e-9)best={to,len,cost};
  }
  const hidden=label.leader==='hidden',short=best.len<minLength;
  routed.push({id,from:{...label.anchor},to:best.to,length:best.len,visible:!hidden&&!short,...(hidden?{reason:'hidden'}:short?{reason:'short'}:{})});
 }
 return routed;
};
const crossingsOf=(leaders,rects,order)=>{
 const out=[],visible=leaders.filter(l=>l.visible);
 for(let i=0;i<visible.length;i++){
  for(let j=i+1;j<visible.length;j++)if(crosses(visible[i].from,visible[i].to,visible[j].from,visible[j].to))out.push({kind:'leader-leader',ids:[visible[i].id,visible[j].id]});
  for(const id of order)if(id!==visible[i].id&&hitsRect(visible[i].from,visible[i].to,rects[id]))out.push({kind:'leader-label',ids:[visible[i].id,id]});
 }
 return out;
};

/** Create a label placer for measured labels with anchor points.
 * Options: `frame`, `safe`, `gap`, `offset` (anchor to label), `sides` (preference order), `order` (`anchor`, `fixed` or `flexible`),
 * `obstacles`, `leaders` (false or `{minLength}`), `weights`, `strategy` (`optimal`, `greedy`, `native`), `maxCandidates`, `limits`.
 * @example const placer=createLabelPlacer({frame,gap:.12,labels}); const result=placer.place();
 */
export const createLabelPlacer=(options={})=>{
 const {frame,safe=frame,space=DEFAULT_SPACE,gap=0.1,offset=gap,sides=['right'],order:orderMode='anchor',obstacles=[],leaders=true,strategy='optimal',
  maxCandidates=64,limits={},stability=0}=options;
 if(!['anchor','fixed','flexible'].includes(orderMode))bad('invalid-input','order accepts anchor, fixed or flexible');
 if(!['optimal','greedy','native'].includes(strategy))bad('invalid-input','strategy accepts optimal, greedy or native');
 if(!Array.isArray(sides)||!sides.length||sides.some(s=>!SIDES.includes(s)))bad('invalid-input','sides is a non-empty list of left, right, above, below');
 if(!finite(gap)||gap<0||!finite(offset)||offset<0)bad('invalid-input','gap and offset are finite and not negative');
 const weights={...DEFAULT_WEIGHTS,...(options.weights??{})};
 const minLength=leaders&&typeof leaders==='object'?leaders.minLength??0:0;
 let labels=new Map(),order=[],pins=new Map(),previous=null;
 const add=raw=>{const l=normalizeLabel(raw);if(labels.has(l.id))bad('duplicate-id',`Duplicate label ${l.id}`,{ids:[l.id]});if(leaders===false)l.leader='removed';labels.set(l.id,l);order.push(l.id);};
 for(const raw of options.labels??[])add(raw);
 const snapshot=()=>({labels:new Map([...labels].map(([k,v])=>[k,{...v}])),order:[...order],pins:new Map(pins)});
 const restore=s=>{labels=s.labels;order=s.order;pins=s.pins;};

 const groupsOf=(assignment)=>{
  const groups=new Map();
  for(const id of order){const g=assignment[id];(groups.get(g)??groups.set(g,[]).get(g)).push(id);}
  for(const [side,ids] of groups){
   if(orderMode==='anchor'){
    const col=side==='left'||side==='right';
    ids.sort((a,b)=>{const la=labels.get(a).anchor,lb=labels.get(b).anchor;return (col?lb.y-la.y:la.x-lb.x)||order.indexOf(a)-order.indexOf(b);});
   }
  }
  return groups;
 };
 const ids=()=>order.slice();
 const baselineMeasured=()=>Object.fromEntries(order.map(id=>[id,copy(labels.get(id).rect)]));
 const solve=(assignment)=>{
  const groups=groupsOf(assignment);
  const items=order.map(id=>({id,rect:labels.get(id).rect,...labels.get(id).extras}));
  const prefer=order.map(id=>({id,near:centerFor(labels.get(id),assignment[id],offset)}));
  if(stability>0&&previous)for(const id of order)if(previous.rects[id]){const r=previous.rects[id];prefer.push({id,near:{x:r.x+r.width/2,y:r.y+r.height/2},weight:stability});}
  const rules=orderMode==='flexible'?undefined:s=>{
   const out=[];
   for(const list of groups.values()){
    for(let i=1;i<list.length;i++){
     const a=s.ref(list[i-1]),b=s.ref(list[i]),name=`order:${list[i-1]} before ${list[i]}`.slice(0,128);
     const col=assignment[list[i]]==='left'||assignment[list[i]]==='right';
     out.push(col?atLeast(b.top,a.bottom.plus(gap),{name}):atLeast(b.left,a.right.plus(gap),{name}));
    }
   }
   return out;
  };
  return placeAround({frame,safe,space,items,obstacles,itemGap:gap,clearance:gap,prefer,pins:Object.fromEntries(pins),rules,limits,
   strategy:'search'});
 };
 const greedy=(assignment)=>{
  const placed={},groups=groupsOf(assignment);
  const sf=safe;
  for(const list of groups.values()){
   const col=['left','right'].includes(assignment[list[0]]);
   const done=[];
   for(const id of list){
    const l=labels.get(id),c=pins.has(id)?null:centerFor(l,assignment[id],offset);
    const p=pins.get(id);
    let r=p?{x:p.x??l.rect.x,y:p.y??l.rect.y,width:l.rect.width,height:l.rect.height}:{x:c.x-l.rect.width/2,y:c.y-l.rect.height/2,width:l.rect.width,height:l.rect.height};
    for(let guard=0;guard<100;guard++){
     const hit=done.find(o=>tooClose(r,placed[o],gap));
     if(!hit)break;
     r=col?{...r,y:placed[hit].y-gap-r.height}:{...r,x:placed[hit].x+placed[hit].width+gap};
    }
    if(r.x<sf.x-1e-6||r.y<sf.y-1e-6||r.x+r.width>sf.x+sf.width+1e-6||r.y+r.height>sf.y+sf.height+1e-6)return failure('unresolved',`Greedy placement pushed ${id} outside the safe region; this does not prove no placement exists`,{ids:[id]});
    placed[id]=r;done.push(id);
   }
  }
  return {ok:true,rects:placed};
 };
 const tooClose=(a,b,g)=>!(a.x+a.width+g<=b.x+1e-9||b.x+b.width+g<=a.x+1e-9||a.y+a.height+g<=b.y+1e-9||b.y+b.height+g<=a.y+1e-9);

 const assignments=()=>{
  const lists=order.map(id=>labels.get(id).side?[labels.get(id).side]:sides);
  const out=[],pick=[];
  const walk=i=>{
   if(out.length>=maxCandidates)return;
   if(i===lists.length){out.push(Object.fromEntries(order.map((id,k)=>[id,pick[k]])));return;}
   for(const s of lists[i]){pick[i]=s;walk(i+1);if(out.length>=maxCandidates)return;}
  };
  walk(0);
  const total=lists.reduce((n,l)=>n*l.length,1);
  return {list:out,truncated:total>out.length};
 };

 const evaluate=(assignment)=>{
  let solved;
  if(strategy==='native')solved={ok:true,rects:baselineMeasured()};
  else if(strategy==='greedy')solved=greedy(assignment);
  else{solved=solve(assignment);if(solved.ok)solved={ok:true,rects:solved.rects,raw:solved};}
  if(!solved.ok)return {ok:false,assignment,failure:solved};
  const rects=solved.rects,idsNow=ids();
  const routed=routeLeaders(labels,rects,idsNow,obstacles,minLength);
  const crossings=leaders===false?[]:crossingsOf(routed,rects,idsNow);
  const overlaps=pairsOf(rects,idsNow);
  const desired=Object.fromEntries(idsNow.map(id=>[id,centerFor(labels.get(id),assignment[id],offset)]));
  const movement=idsNow.reduce((n,id)=>{const r=rects[id];return n+l1({x:r.x+r.width/2,y:r.y+r.height/2},desired[id]);},0);
  const prev=previous?idsNow.reduce((n,id)=>previous.rects[id]?n+l1(rects[id],previous.rects[id]):n,0):0;
  const sideChanges=previous?idsNow.filter(id=>previous.sides[id]&&previous.sides[id]!==assignment[id]).length:0;
  const leaderLength=routed.filter(l=>l.visible).reduce((n,l)=>n+l.length,0);
  const score={movement,previous:prev,leaderLength,crossings:crossings.length,sideChanges,overlaps:overlaps.length};
  score.total=weights.movement*movement+weights.previous*prev+weights.leader*leaderLength+weights.crossing*crossings.length+weights.sideChange*sideChanges+weights.overlap*overlaps.length;
  return {ok:true,assignment,rects,routed,crossings,overlaps,score,raw:solved.raw};
 };

 const retained=extra=>({retained:true,placements:previous?previous.placements:[],rects:previous?{...previous.rects}:{},...extra});
 const place=()=>{
  try{
   if(!order.length)return {ok:true,outcome:'unchanged',strategy,placements:[],rects:{},leaders:[],crossings:[],overlaps:{before:[],after:[]},displacement:{total:0,perLabel:{}},score:{total:0},candidates:[]};
   const {list,truncated}=assignments(),tried=list.map((a,i)=>({index:i,...evaluate(a)}));
   const good=tried.filter(t=>t.ok);
   const summary=tried.map(t=>({sides:t.assignment,ok:t.ok,...(t.ok?{score:t.score}:{reason:t.failure.reason,category:t.failure.category})}));
   if(!good.length){
    const first=tried[0].failure,anyBudget=tried.some(t=>t.failure.reason==='budget-exhausted');
    const reason=anyBudget?'budget-exhausted':first.reason;
    return {...failure(reason,first.message,first.detail),strategy,...retained({}),candidates:summary.slice(0,8),truncated};
   }
   let best=good[0];
   for(const t of good)if(t.score.total<best.score.total-1e-9)best=t;
   const idsNow=ids(),measured=baselineMeasured();
   const placements=idsNow.map(id=>{const l=labels.get(id),r=best.rects[id];return {id,rect:copy(r),from:copy(measured[id]),side:best.assignment[id],anchor:{...l.anchor},delta:{dx:r.x-measured[id].x,dy:r.y-measured[id].y},pinned:pins.has(id),...l.extras};});
   const perLabel=Object.fromEntries(idsNow.map(id=>[id,Math.abs(best.rects[id].x-measured[id].x)+Math.abs(best.rects[id].y-measured[id].y)]));
   const total=Object.values(perLabel).reduce((a,b)=>a+b,0);
   const before=pairsOf(measured,idsNow);
   const unchanged=previous&&idsNow.every(id=>previous.rects[id]&&Math.abs(previous.rects[id].x-best.rects[id].x)<1e-9&&Math.abs(previous.rects[id].y-best.rects[id].y)<1e-9)&&idsNow.length===Object.keys(previous.rects).length;
   const sidesNow=best.assignment;
   previous={rects:Object.fromEntries(idsNow.map(id=>[id,copy(best.rects[id])])),sides:{...sidesNow},placements};
   return {ok:true,outcome:unchanged?'unchanged':'applied',strategy,placements,rects:Object.fromEntries(idsNow.map(id=>[id,copy(best.rects[id])])),
    leaders:best.routed,crossings:best.crossings,overlaps:{before,after:best.overlaps},displacement:{total,perLabel},score:best.score,
    candidates:summary.sort((a,b)=>(a.ok===b.ok?0:a.ok?-1:1)||((a.score?.total??0)-(b.score?.total??0))).slice(0,5),truncated,
    optimal:strategy==='optimal'&&!!best.raw?.optimal,plan:best.raw?.plan,retained:false,
    ...(best.crossings.length?{unavoidable:best.crossings,note:'Crossings remain in the best candidate. Leader routing is not an affine guarantee.'}:{})};
  }catch(error){return {...caught(error),...retained({})};}
 };
 const mutate=fn=>{
  const saved=snapshot();
  try{fn();}catch(error){restore(saved);return {...caught(error),...retained({})};}
  const result=place();
  if(!result.ok)restore(saved);
  return result;
 };
 const has=id=>{if(!labels.has(id))bad('unknown-id',`Unknown label ${id}`,{ids:[id]});};
 return {
  get ids(){return ids();},
  get placements(){return previous?previous.placements:[];},
  get rects(){return previous?{...previous.rects}:{};},
  place,
  insert:raw=>mutate(()=>add(raw)),
  remove:id=>mutate(()=>{has(id);labels.delete(id);order=order.filter(x=>x!==id);pins.delete(id);if(previous){delete previous.rects[id];delete previous.sides[id];}}),
  update:(id,patch)=>mutate(()=>{
   has(id);
   if(!patch||typeof patch!=='object'||Object.keys(patch).some(k=>!['rect','anchor','side'].includes(k)))bad('invalid-input','update accepts rect, anchor and side');
   const next=normalizeLabel({...labels.get(id).extras,id,rect:patch.rect??labels.get(id).rect,anchor:patch.anchor??labels.get(id).anchor,side:'side' in patch?patch.side:labels.get(id).side});
   next.leader=labels.get(id).leader;labels.set(id,next);
  }),
  reorder:list=>mutate(()=>{
   if(orderMode==='anchor')bad('invalid-input','Order follows the anchors; create the placer with order: "fixed" to reorder by hand');
   if(!Array.isArray(list)||list.length!==order.length||new Set(list).size!==list.length||list.some(id=>!labels.has(id)))bad('invalid-input','reorder needs every label id exactly once');
   order=[...list];
  }),
  pin:(id,at)=>mutate(()=>{has(id);if(!at||typeof at!=='object'||!Object.keys(at).length||Object.entries(at).some(([k,v])=>!['x','y','left','right','top','bottom','centerX','centerY'].includes(k)||!finite(v)))bad('invalid-input','pin accepts finite x, y, left, right, top, bottom, centerX, centerY');pins.set(id,{...at});}),
  release:id=>mutate(()=>{has(id);if(!pins.has(id))bad('invalid-input',`${id} is not pinned`,{ids:[id]});pins.delete(id);}),
  showLeader:id=>mutate(()=>{has(id);if(leaders===false)bad('invalid-input','Leaders are disabled for this placer');labels.get(id).leader='shown';}),
  hideLeader:id=>mutate(()=>{has(id);if(leaders===false)bad('invalid-input','Leaders are disabled for this placer');labels.get(id).leader='hidden';}),
  removeLeader:id=>mutate(()=>{has(id);labels.get(id).leader='removed';})
 };
};

/** An ecmanim placement solver for labels: positions only, from anchor points looked up by item id.
 * `anchors` is `{ id: {x, y} }` or `(id) => point`. Items without an anchor use their own center.
 * Fixed items become obstacles. Use `createLabelPlacer` directly when you need leaders.
 * @example planPlacement(labels,{solver:createLabelSolver({anchors,gap:.12})})
 */
export const createLabelSolver=(options={})=>{
 const {anchors={},fingerprint,...rest}=options;
 const solver=problem=>{
  const lookup=id=>typeof anchors==='function'?anchors(id):anchors[id];
  const moving=problem.items.filter(i=>i.movable!==false),fixed=problem.items.filter(i=>i.movable===false);
  try{
   const placer=createLabelPlacer({...rest,frame:problem.frame,safe:problem.safe??problem.frame,space:problem.space,leaders:false,
    obstacles:[...(rest.obstacles??[]),...fixed.map(i=>({id:i.id,rect:i.rect}))],
    labels:moving.map(i=>({id:i.id,rect:i.rect,anchor:lookup(i.id)??{x:i.rect.x+i.rect.width/2,y:i.rect.y+i.rect.height/2}}))});
   const result=placer.place();
   if(!result.ok){const {ok,reason,category,detail,message}=result;return {ok,reason,category,...(detail===undefined?{}:{detail}),message};}
   return {ok:true,placements:result.placements.map(p=>({id:p.id,rect:{...p.rect}}))};
  }catch(error){const r=caught(error);return {ok:false,reason:r.reason,category:r.category,message:r.message,...(r.detail===undefined?{}:{detail:r.detail})};}
 };
 solver.fingerprint=typeof fingerprint==='string'?fingerprint:'constrain-labels:'+JSON.stringify({...rest,anchors:typeof anchors==='function'?'fn':anchors});
 return solver;
};
