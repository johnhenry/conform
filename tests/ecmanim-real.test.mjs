// Real ecmanim output, captured by tooling/ecmanim-capture.mjs, run through the adapter. ecmanim is never imported here.
// With ECMANIM_CHECKOUT (a checkout with the measurement API) and ECMANIM_COMPARE_CHECKOUT (ecmanim#213's branch, which has
// examples/measure-compare) the same assertions also run against a fresh capture; without them those tests skip with a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createScene,createLabelPlacer,createLabelSolver,createTopLeftSolver,checkPlacements,applyPlan,toContainerRect} from '../extensions/ecmanim.mjs';

const read=name=>JSON.parse(readFileSync(new URL(`./fixtures/${name}`,import.meta.url),'utf8'));
const WORLD={name:'world',units:'scene',origin:'center',yAxis:'up'};
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const nearRect=(a,b,e=1e-6)=>{for(const k of ['x','y','width','height'])near(a[k],b[k],e);};

const checkMeasured=data=>{
 const {frame,labels,line,empty}=data,before=labels.before;
 const item=(b,extra={})=>({id:b.id,rect:b.bounds.collision,stamp:b.bounds.stamp,text:b.text,...extra});

 // a real measurement carries a world stamp: the default camera scene refuses it, a world scene accepts it
 assert.throws(()=>createScene({frame,items:[item(before[0])]}),e=>e.reason==='space-mismatch'&&e.category==='invalid'&&e.detail.part==='measurement');
 const scene=createScene({frame,space:WORLD,items:before.map(b=>item(b))});
 assert.deepEqual(scene.ids,before.map(b=>b.id));
 // the text metrics and the anchor report are stamped too, and are checked on their own
 assert.throws(()=>createScene({frame,space:WORLD,items:[{id:'T',rect:before[0].bounds.collision,text:{...before[0].text,stamp:{...before[0].text.stamp,space:{...WORLD,name:'camera'}}}}]}),
  e=>e.reason==='space-mismatch'&&e.detail.part==='text metrics');
 assert.throws(()=>createScene({frame,space:WORLD,items:[{id:'L',rect:before[0].bounds.collision,anchors:{...line.anchors,stamp:{...line.anchors.stamp,space:{...WORLD,name:'camera'}}}}]}),
  e=>e.reason==='space-mismatch'&&e.detail.part==='anchors');
 assert.equal(scene.anchor(before[0].id,'firstBaseline').ok,true,'real text metrics give a baseline');
 assert.equal(scene.anchor(before[0].id,'inkLeft').ok,true);

 // the whole measureAnchors report is accepted
 const lineScene=createScene({frame,space:WORLD,items:[...before.slice(0,1).map(b=>item(b)),{id:line.id,rect:line.bounds.collision,anchors:line.anchors,movable:false},{id:'empty',rect:{x:5,y:3,width:1,height:1},anchors:empty.anchors,movable:false}]});
 const rep=line.anchors.anchors;
 for(const name of ['start','end','centroid']){
  const a=lineScene.anchor(line.id,name);
  assert.equal(a.ok,true,name);assert.equal(a.kind,'sampled');assert.equal(a.exact,false);
  nearRect({x:a.point.x,y:a.point.y,width:0,height:0},{x:rep[name].x,y:rep[name].y,width:0,height:0},1e-9);
 }
 // top/bottom/left/right are ecmanim's sampled edge-midpoint POINTS, not axis-only edges
 for(const name of ['top','bottom','left','right']){
  const a=lineScene.anchor(line.id,name);
  assert.equal(a.axis,'point',name);assert.equal(a.kind,'sampled');near(a.point.x,rep[name].x,1e-9);near(a.point.y,rep[name].y,1e-9);
 }
 // center and corners are computed from the rectangle; a sampled duplicate is ignored
 const center=lineScene.anchor(line.id,'center');
 assert.equal(center.kind,'rect');assert.equal(center.exact,true);
 const r=line.bounds.collision.rect;near(center.point.x,r.x+r.width/2);near(center.point.y,r.y+r.height/2);
 assert.equal(lineScene.anchor(line.id,'top-left').kind,'rect');
 // axis-only edges are spelled edge:*
 const edge=lineScene.anchor(line.id,'edge:left');
 assert.equal(edge.axis,'x');assert.equal(edge.edge,'left');assert.equal(edge.kind,'rect');
 // sampled path points are path:<index>; an index past the samples is unavailable
 line.anchors.pathSamples.forEach((p,i)=>{const a=lineScene.anchor(line.id,`path:${i}`);assert.equal(a.ok,true);near(a.point.x,p.x,1e-9);near(a.point.y,p.y,1e-9);});
 const past=lineScene.anchor(line.id,`path:${line.anchors.pathSamples.length}`);
 assert.equal(past.reason,'anchor-unavailable');assert.equal(past.category,'missing');
 // undefinedAnchors carry ecmanim's reason
 for(const u of empty.anchors.undefinedAnchors){
  const a=lineScene.anchor('empty',u.anchor);
  if(['center','top-left','top-right','bottom-left','bottom-right','top','bottom','left','right'].includes(u.anchor))continue; // rectangle points are computed from the item's own rectangle
  assert.equal(a.reason,'anchor-unavailable',u.anchor);assert.equal(a.category,'missing');assert.equal(a.detail.reason,u.reason);
 }
 assert.ok(empty.anchors.undefinedAnchors.some(u=>u.anchor==='start'),'the empty mobject has undefined anchors');

 // plan with the real rectangles and compare with what ecmanim measures after the move
 const placer=createLabelPlacer({frame,space:WORLD,gap:.12,offset:.15,labels:before.map((b,i)=>({id:b.id,rect:b.bounds.collision,anchor:data.anchorsWorld[i]}))});
 const planned=placer.place();
 assert.ok(planned.ok,planned.message);
 assert.equal(planned.outcome,'planned','a plan is not applied');
 for(const [i,b] of labels.after.entries()){
  nearRect(b.bounds.collision.rect,planned.rects[b.id],1e-6); // projected-bounds check: what ecmanim measured after moving equals the plan
  const dx=planned.placements[i].delta.dx,dy=planned.placements[i].delta.dy,px=data.pixelsPerUnit;
  const was=before[i].bounds.projected.envelope,now=b.bounds.projected.envelope;
  near(now.x-was.x,dx*px,1e-3);near(now.y-was.y,-dy*px,1e-3); // output pixels are Y down
 }
 const audit=checkPlacements({frame,safe:frame,items:before.map(b=>({id:b.id,rect:b.bounds.collision.rect})),itemGap:.12},Object.fromEntries(labels.after.map(b=>[b.id,b.bounds.collision.rect])));
 assert.equal(audit.ok,true,JSON.stringify(audit.violations));
 const native=checkPlacements({frame,safe:frame,items:before.map(b=>({id:b.id,rect:b.bounds.collision.rect})),itemGap:.12},Object.fromEntries(before.map(b=>[b.id,b.bounds.collision.rect])));
 assert.equal(native.ok,false,'the unmoved labels overlap');
 const wrote=[],sceneApply=createScene({frame,space:WORLD,items:before.map(b=>item(b))});
 const plan=sceneApply.plan();
 assert.equal(applyPlan(plan,{measure:id=>before.find(b=>b.id===id).bounds.collision,write:id=>wrote.push(id)}).outcome,'unchanged');
};

test('real measureBounds, measureText and measureAnchors output drives the adapter (captured fixture)',()=>checkMeasured(read('ecmanim-measured.json')));

test('a world-space anchor given to a camera-space problem converts or is rejected; a panned camera no longer silently offsets (real planPlacement problem)',()=>{
 const data=read('ecmanim-measured.json'),{problem,frameCenter}=data.problems.panned;
 assert.deepEqual(frameCenter,[2,1,0]);assert.equal(problem.space.name,'camera');
 const world=Object.fromEntries(problem.items.map((it,i)=>[it.id,data.anchorsWorld[i]]));
 const plain=createLabelSolver({anchors:world,anchorSpace:WORLD,gap:.12,offset:.15})(problem);
 assert.equal(plain.ok,false);assert.equal(plain.reason,'space-mismatch');assert.equal(plain.category,'invalid');
 const solve=createLabelSolver({anchors:world,anchorSpace:WORLD,anchorTransform:{center:{x:frameCenter[0],y:frameCenter[1]}},gap:.12,offset:.15});
 const out=solve(problem);
 assert.ok(out.ok,out.message);
 // the labels sit beside their anchors in camera terms: anchor (3, y) is (1, y-1) on screen, so a label's x is right of 1
 for(const [i,p] of out.placements.entries()){
  assert.ok(p.rect.x>=1+.15-1e-6,'to the right of the camera-space anchor');
  const camY=data.anchorsWorld[i].y-frameCenter[1];
  assert.ok(Math.abs(p.rect.y+p.rect.height/2-camY)<1,'near the camera-space anchor, not offset by the pan');
 }
 // a function transform works too, and a per-anchor space label wins over anchorSpace
 const viaFn=createLabelSolver({anchors:Object.fromEntries(Object.entries(world).map(([k,v])=>[k,{...v,space:WORLD}])),anchorTransform:p=>({x:p.x-2,y:p.y-1}),gap:.12,offset:.15})(problem);
 assert.ok(viaFn.ok);assert.deepEqual(viaFn.placements,out.placements);
 // the same problem with anchors that say nothing about space is trusted as the problem's space (documented)
 assert.ok(createLabelSolver({anchors:world,gap:.12,offset:.15})(problem).ok);
});

const checkSlot=data=>{
 const {fixture,chart,pins,calls}=data,gap=fixture.rules.gap;
 // ecmanim's runChartComparison with the real solver: no overlaps, inside the safe region, gap kept, leaders on their labels
 assert.equal(chart.native.overlapPairs,3);
 assert.equal(chart.constrained.overlapPairs,0);assert.equal(chart.constrained.insideSafe,true);
 assert.ok(chart.constrained.minGap>=gap-1e-6);assert.equal(chart.constrained.leaderMisalignment,0);assert.equal(chart.constrained.leaderCrossings,0);
 assert.ok(chart.constrained.totalAbsDisplacement<=chart.stacking.totalAbsDisplacement+1e-9,'no more movement than plain stacking');
 // runPinScenario: pin holds, a contradictory pin is rejected and explained, the previous placement is kept, removing it recovers
 assert.equal(pins.pinned.ok,true);
 assert.equal(pins.conflict.ok,false);assert.equal(pins.conflict.category,'conflict');assert.equal(pins.conflict.outcome,'retained');
 assert.deepEqual(pins.conflict.detail.conflict.rules.map(r=>r.name).sort(),pins.conflict.detail.ids.map(id=>`pin:${id}`).sort());
 assert.deepEqual(pins.rects.conflict,pins.rects.pinned,'the previous valid placement is kept');
 assert.equal(pins.recovered.ok,true);
 // the real TopLeftSolver problems: replay every call and get the recorded answer
 const solve=createTopLeftSolver();
 for(const call of [...calls.chart,...calls.pins]){
  const again=solve(call.problem);
  assert.equal(again.ok,call.answer.ok);
  if(again.ok){
   assert.deepEqual(again.placements.map(p=>p.id),call.answer.placements.map(p=>p.id));
   again.placements.forEach((p,i)=>nearRect(p.rect,call.answer.placements[i].rect,1e-6));
   for(const [id,at] of Object.entries(call.problem.rules.pins??{}))nearRect({...again.placements.find(p=>p.id===id).rect,width:0,height:0},{...at,width:0,height:0},1e-9); // a pin is exact
  }else{assert.equal(again.reason,call.answer.reason);assert.equal(again.category,call.answer.category);}
 }
};

test('constrain in ecmanim#213\'s top-left slot: the chart comparison and the pin scenario (captured run)',()=>checkSlot(read('ecmanim-slot.json')));

const live=(mode,env)=>{
 const checkout=process.env[env];
 if(!checkout)return {skip:`set ${env} to an ecmanim checkout to also capture ${mode} output live`};
 return {};
};
const capture=(mode,checkout)=>{
 const dir=mkdtempSync(join(tmpdir(),'ecmanim-capture-'));
 try{
  const run=spawnSync(process.execPath,[new URL('../tooling/ecmanim-capture.mjs',import.meta.url).pathname,checkout,mode,dir],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  return JSON.parse(readFileSync(join(dir,mode==='measure'?'ecmanim-measured.json':'ecmanim-slot.json'),'utf8'));
 }finally{rmSync(dir,{recursive:true,force:true});}
};
test('live: the same checks against a fresh capture from an ecmanim checkout',live('measure','ECMANIM_CHECKOUT'),()=>checkMeasured(capture('measure',process.env.ECMANIM_CHECKOUT)));
test('live: the slot proof against ecmanim#213\'s checkout',live('slot','ECMANIM_COMPARE_CHECKOUT'),()=>checkSlot(capture('slot',process.env.ECMANIM_COMPARE_CHECKOUT)));
void toContainerRect;
