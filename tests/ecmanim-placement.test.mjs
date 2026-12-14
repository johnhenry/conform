import test from 'node:test';
import assert from 'node:assert/strict';
import {placeAround,checkPlacements,createPlacementSolver} from '../extensions/ecmanim.mjs';
import {rightOf} from '../model/recipes.mjs';

const FRAME={x:-7.111,y:-4,width:14.222,height:8};
const R=(x,y,width,height)=>({x,y,width,height});
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const move=(result,id)=>{const p=result.placements.find(q=>q.id===id);return Math.abs(p.delta.dx)+Math.abs(p.delta.dy);};

test('one item overlapping one obstacle moves the least distance and the result is verified independently',()=>{
 const problem={frame:FRAME,items:[{id:'L',rect:R(-1,-0.4,2,0.8)}],obstacles:[{id:'wall',rect:R(-0.5,-2,1,4)}],clearance:.1};
 const out=placeAround(problem);
 assert.ok(out.ok,out.message);
 assert.equal(out.strategy,'search');assert.equal(out.verified,true);assert.deepEqual(out.violations,[]);
 // Every side is a candidate; the nearest edge wins: left of the wall needs L.right <= -0.6, a move of 1.6; above/below need 1.7 and 1.7.
 near(move(out,'L'),1.6);near(out.score.displacement,1.6);
 assert.equal(out.choices.length,1);assert.equal(out.choices[0].side,'left');
 assert.equal(checkPlacements(problem,out.rects).ok,true);
 assert.equal(checkPlacements(problem,{L:R(-1,-0.4,2,0.8)}).violations[0].reason,'overlap');
 assert.equal(out.plan.ok,true);assert.deepEqual(out.plan.moved,['L']);
});

test('ties break deterministically in left, right, above, below order and repeat exactly',()=>{
 const problem={frame:FRAME,items:[{id:'L',rect:R(-1,-1,2,2)}],obstacles:[{rect:R(-1,-1,2,2)}]};
 const a=placeAround(problem),b=placeAround(problem);
 assert.ok(a.ok);assert.deepEqual(a.placements,b.placements);assert.deepEqual(a.candidates,b.candidates);
 assert.equal(a.choices[0].side,'left');
});

test('static pruning explains sides that cannot fit, and only the open side is used',()=>{
 // Obstacle spans the full height except a gap on the right; item must go right.
 const problem={frame:R(0,0,6,4),items:[{id:'L',rect:R(1,1,2,1)}],obstacles:[{rect:R(0,0,2.5,4)}]};
 const out=placeAround({...problem,items:[{id:'L',rect:R(1,1,2,1)}],obstacles:[{rect:R(0.5,0,2,4)}]});
 assert.ok(out.ok,out.message);assert.equal(out.choices[0].side,'right');
 assert.ok(out.candidates.some(c=>c.status==='does-not-fit'));
 near(out.rects.L.x,2.5);
});

test('an empty feasible region is infeasible, not unknown',()=>{
 const none=placeAround({frame:R(0,0,4,2),items:[{id:'L',rect:R(1,.5,2,1)}],exclusions:[R(0,0,4,2)]});
 assert.equal(none.ok,false);assert.equal(none.reason,'infeasible');assert.equal(none.category,'conflict');assert.equal(none.detail.stage,'search');
 const big=placeAround({frame:R(0,0,4,2),items:[{id:'L',rect:R(0,0,6,1)}]});
 assert.equal(big.reason,'infeasible');
});

test('contradictory pins are explained with the rules that clash',()=>{
 const out=placeAround({frame:FRAME,items:[{id:'A',rect:R(-3,0,2,1)},{id:'B',rect:R(1,0,2,1)}],pins:{A:{x:0,y:0},B:{x:.5,y:0}},
  rules:s=>rightOf(s.ref('A'),s.ref('B'),{gap:.5,name:'A after B'})});
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');assert.equal(out.detail.stage,'root');
 const names=out.detail.conflict.rules.map(r=>r.name);
 assert.ok(names.includes('pin:A')&&names.includes('pin:B')&&names.includes('A after B'),names.join());
});

test('budget exhaustion is reported as unknown, never as infeasible',()=>{
 const items=['A','B','C'].map((id,i)=>({id,rect:R(-1+i*.05,-.5,2,1)}));
 const out=placeAround({frame:FRAME,items,limits:{nodes:3}});
 assert.equal(out.ok,false);assert.equal(out.reason,'budget-exhausted');assert.equal(out.category,'conflict');assert.equal(out.detail.limit,3);
 assert.ok(out.nodes<=3);assert.ok(out.candidates.length>0);
 const full=placeAround({frame:FRAME,items});
 assert.ok(full.ok,full.message);assert.equal(full.verified,true);
});

test('unsupported geometry and bad input are named',()=>{
 assert.equal(placeAround({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)}],obstacles:[{polygon:[[0,0],[1,0],[0,1]]}]}).reason,'unsupported-geometry');
 assert.equal(placeAround({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)}],exclusions:[{circle:{r:1}}]}).reason,'unsupported-geometry');
 assert.equal(placeAround({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)}],strategy:'magic'}).reason,'invalid-input');
 assert.equal(placeAround({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)}],pins:{Z:{x:0}}}).reason,'unknown-target');
 assert.equal(placeAround({frame:FRAME,items:[]}).reason,'invalid-input');
 assert.equal(placeAround(null).reason,'invalid-input');
});

test('intentional intersections are allowed per pair and reported, not hidden',()=>{
 const problem={frame:FRAME,items:[{id:'badge',rect:R(-1,-.5,2,1)}],obstacles:[{id:'node',rect:R(-.5,-.5,1,1)},{id:'wall',rect:R(2.5,-3,1,6)}],allowOverlap:[['badge','node']],clearance:.1};
 const out=placeAround(problem);
 assert.ok(out.ok);assert.equal(move(out,'badge'),0);
 assert.deepEqual(out.allowedOverlaps,[{reason:'overlap',ids:['badge','node']}]);
 const strict=placeAround({...problem,allowOverlap:[]});
 assert.ok(strict.ok);assert.ok(move(strict,'badge')>0);
 const wild=placeAround({...problem,allowOverlap:[['*','node']]});assert.equal(move(wild,'badge'),0);
});

test('rotated graphics are conservative envelopes and are flagged',()=>{
 const envelope=R(-1.2,-1.2,2.4,2.4);
 const out=placeAround({frame:FRAME,items:[{id:'L',rect:R(-.5,-.2,1,.4)}],obstacles:[{id:'rotated',rect:envelope,exact:false}]});
 assert.ok(out.ok);assert.deepEqual(out.conservative,['rotated']);assert.match(out.notes[0],/conservative/);
 assert.equal(out.verified,true);
});

test('three strategies: fixed order ignores obstacles, greedy is feasible but not optimal, search is optimal',()=>{
 const items=[{id:'A',rect:R(-1,-.5,2,1)},{id:'B',rect:R(-.8,-.2,2,1)},{id:'C',rect:R(-.6,.1,2,1)}];
 const problem={frame:FRAME,items,obstacles:[{id:'bar',rect:R(-4,-.3,8,.6)}],clearance:.1,itemGap:.1};
 const search=placeAround(problem),greedy=placeAround({...problem,strategy:'greedy'}),fixed=placeAround({...problem,strategy:'fixed-order'});
 assert.ok(search.ok&&greedy.ok&&fixed.ok);
 assert.equal(search.verified,true);assert.equal(greedy.verified,true);
 assert.equal(fixed.verified,false);assert.ok(fixed.violations.some(v=>v.ids.includes('bar')));
 assert.ok(search.score.displacement<=greedy.score.displacement+1e-6);
 assert.equal(search.optimal,true);assert.equal(greedy.optimal,false);
 assert.deepEqual(fixed.order,['A','B','C'].sort((p,q)=>items.find(i=>i.id===q).rect.y-items.find(i=>i.id===p).rect.y));
});

test('initially overlapping labels separate with the fewest total moves',()=>{
 const items=['A','B','C'].map((id,i)=>({id,rect:R(-1,-.4+i*.1,2,.8)}));
 const out=placeAround({frame:FRAME,items,itemGap:.1});
 assert.ok(out.ok,out.message);assert.equal(out.verified,true);
 assert.equal(checkPlacements({frame:FRAME,items,itemGap:.1},{A:R(-1,-.4,2,.8),B:R(-1,-.3,2,.8),C:R(-1,-.2,2,.8)}).violations.length,3);
 assert.ok(out.nodes>1);
});

test('preferences pull toward a point and pins stay fixed',()=>{
 const out=placeAround({frame:FRAME,items:[{id:'A',rect:R(-1,0,2,1)},{id:'B',rect:R(2,0,2,1)}],prefer:[{id:'A',near:{x:-4,y:2}}],pins:{B:{x:2,y:0}}});
 assert.ok(out.ok);near(out.rects.A.x+1,-4,1e-5);near(out.rects.A.y+.5,2,1e-5);near(out.rects.B.x,2);near(out.rects.B.y,0);
 assert.equal(out.score.preference<1e-5,true);
});

test('the solver plugs into ecmanim placement problems structurally',()=>{
 const solver=createPlacementSolver({clearance:.1});
 assert.equal(typeof solver.fingerprint,'string');
 const problem={version:1,stamp:{},space:{name:'camera',units:'scene',origin:'center',yAxis:'up'},frame:FRAME,safe:null,
  items:[{id:'Text#1',name:'Text',rect:R(-1,-.4,2,.8),movable:true},{id:'Dot#2',name:'Dot',rect:R(-.5,-.5,1,1),movable:false}]};
 const out=solver(problem);
 assert.ok(out.ok);assert.deepEqual(out.placements.map(p=>p.id),['Text#1']);
 const placed=out.placements[0].rect;near(placed.width,2);near(placed.height,.8);
 assert.equal(checkPlacements({frame:FRAME,items:problem.items,clearance:.1},{'Text#1':placed}).ok,true);
 const bad=createPlacementSolver()({...problem,items:[{id:'A',rect:R(0,0,40,1),movable:true}]});
 assert.equal(bad.ok,false);assert.equal(bad.reason,'infeasible');assert.equal(bad.category,'conflict');
 assert.match(createPlacementSolver({rules:()=>[]}).fingerprint,/^constrain-placement:.*fn:/,'a rules function contributes its source, never the bare word fn');
 assert.notEqual(createPlacementSolver({rules:()=>[1]}).fingerprint,createPlacementSolver({rules:()=>[2]}).fingerprint);
 assert.equal(createPlacementSolver({clearance:.1}).fingerprint,createPlacementSolver({clearance:.1}).fingerprint);
 assert.notEqual(createPlacementSolver({clearance:.1}).fingerprint,createPlacementSolver({clearance:.2}).fingerprint);
 assert.equal(createPlacementSolver({rules:()=>[],fingerprint:'mine'}).fingerprint,'mine');
 const wrongSpace=solver({...problem,space:{name:'frame',units:'px',origin:'top-left',yAxis:'down'},items:[{id:'T',rect:R(0,0,1,1),movable:true,space:{name:'camera',units:'scene',origin:'center',yAxis:'up'}}]});
 assert.ok(wrongSpace.ok===true||wrongSpace.reason==='space-mismatch');
});

const stack3=()=>({frame:FRAME,items:[{id:'A',rect:R(-1,-.5,2,1)},{id:'B',rect:R(-.8,-.2,2,1)},{id:'C',rect:R(-.6,.1,2,1)}],itemGap:.1});

test('the solve budget keeps a collision-free arrangement that is already waiting; it is not proved minimal',()=>{
 const problem=stack3(),full=placeAround(problem);
 assert.ok(full.ok);assert.equal(full.optimal,true);
 let sawKept=false;
 for(let n=1;n<=full.nodes+1;n++){
  const r=placeAround({...problem,limits:{nodes:n}});
  if(r.ok&&r.optimal===false){
   sawKept=true;assert.equal(r.verified,true);assert.equal(r.budgetStopped,true);
   assert.equal(checkPlacements(problem,r.rects).ok,true);
  }
  if(!r.ok){assert.equal(r.reason,'budget-exhausted');assert.equal((r.candidates??[]).filter(c=>c.status==='accepted').length,0,`budget ${n}: failed although an accepted candidate was evaluated`);}
 }
 assert.ok(sawKept,'some budget stops with a valid arrangement in hand');
});

test('greedy never moves a pinned item and honours every pin key; a pin it cannot honour rejects',()=>{
 const items=['A','B','C'].map((id,i)=>({id,rect:R(-1+i*.05,-.5,2,1)}));
 const pinned=at=>placeAround({frame:FRAME,items,itemGap:.1,strategy:'greedy',pins:{B:at}});
 const exact=(at,expected)=>{const r=pinned(at);assert.ok(r.ok,r.message);const b=r.rects.B;for(const k of Object.keys(expected))near(b[k],expected[k]);return r;};
 exact({x:3,y:1},{x:3,y:1});
 exact({top:2},{y:1});               // top is the larger y: 2 - height 1
 exact({right:5,bottom:-2},{x:3,y:-2});
 exact({centerX:-4,centerY:3},{x:-5,y:2.5});
 const r=exact({left:2},{x:2,y:-.5}); // only x given: y stays where it was measured
 assert.equal(r.verified,true);
 assert.equal(pinned({x:50,y:0}).ok,false);
 const bad=pinned({x:50,y:0});assert.equal(bad.reason,'infeasible');assert.equal(bad.category,'conflict');assert.equal(bad.detail.stage,'pins');
 // two full pins on top of each other, and a pin onto an obstacle
 const clash=placeAround({frame:FRAME,items,itemGap:.1,strategy:'greedy',pins:{A:{x:0,y:0},B:{x:.5,y:0}}});
 assert.equal(clash.ok,false);assert.equal(clash.reason,'infeasible');
 const wall=placeAround({frame:FRAME,items,obstacles:[{id:'wall',rect:R(2,-1,1,2)}],clearance:.1,itemGap:.1,strategy:'greedy',pins:{A:{x:2,y:-.5}}});
 assert.equal(wall.ok,false);assert.equal(wall.reason,'infeasible');assert.deepEqual(wall.detail.ids,['A','wall']);
 assert.equal(placeAround({frame:FRAME,items,strategy:'greedy',pins:{A:{top:1,bottom:3}}}).reason,'infeasible','a pin that asks for two positions is rejected');
});

test('colliding full pins are explained with the pin rules, in search too',()=>{
 const out=placeAround({frame:FRAME,items:[{id:'A',rect:R(-3,0,2,1)},{id:'B',rect:R(1,0,2,1)}],itemGap:.1,pins:{A:{x:0,y:0},B:{x:.5,y:0}}});
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');assert.equal(out.category,'conflict');
 assert.equal(out.detail.stage,'pins');assert.deepEqual(out.detail.conflict.rules.map(r=>r.name),['pin:A','pin:B']);
 const wall=placeAround({frame:FRAME,items:[{id:'A',rect:R(-3,0,2,1)}],obstacles:[{id:'wall',rect:R(0,0,2,1)}],clearance:.1,pins:{A:{x:.5,y:0}}});
 assert.equal(wall.reason,'infeasible');assert.deepEqual(wall.detail.ids,['A','wall']);
 const spaced=placeAround({frame:FRAME,items:[{id:'A',rect:R(-3,0,2,1)},{id:'B',rect:R(1,0,2,1)}],itemGap:.1,pins:{A:{x:0,y:0},B:{x:2.5,y:0}}});
 assert.ok(spaced.ok,'pins that do not collide are fine');
});

test('a plan is not an applied result: the outcome is planned or unchanged',()=>{
 const moved=placeAround({frame:FRAME,items:[{id:'A',rect:R(-1,-.5,2,1)},{id:'B',rect:R(-.5,-.2,2,1)}],itemGap:.1});
 assert.equal(moved.outcome,'planned');
 const still=placeAround({frame:FRAME,items:[{id:'A',rect:R(-4,-.5,2,1)},{id:'B',rect:R(2,-.2,2,1)}],itemGap:.1});
 assert.equal(still.outcome,'unchanged');
});
