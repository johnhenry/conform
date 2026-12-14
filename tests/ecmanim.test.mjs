import test from 'node:test';
import assert from 'node:assert/strict';
import {createScene,applyPlan,toContainerRect,fromContainerRect,equalGaps,distributeCenters} from '../extensions/ecmanim.mjs';
import {above,below,rightOf,alignLeft,centerOn} from '../model/recipes.mjs';
import {createLayout,equal,atLeast} from '../model/index.mjs';

const FRAME={x:-7.111,y:-4,width:14.222,height:8};
const item=(id,x,y,width,height,extra={})=>({id,rect:{x,y,width,height},...extra});
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const nearRect=(a,b)=>{for(const k of ['x','y','width','height'])near(a[k],b[k]);};

test('scene rectangles convert to the top-left, Y-down container and back, exactly',()=>{
 const bottomLeft={x:FRAME.x,y:FRAME.y,width:2,height:1},topLeft={x:FRAME.x,y:3,width:2,height:1};
 assert.deepEqual(toContainerRect(bottomLeft,FRAME),{x:0,y:7,width:2,height:1});
 assert.deepEqual(toContainerRect(topLeft,FRAME),{x:0,y:0,width:2,height:1});
 for(const r of [bottomLeft,topLeft,{x:1.25,y:-0.5,width:3,height:0.75}])nearRect(fromContainerRect(toContainerRect(r,FRAME),FRAME),r);
 assert.throws(()=>toContainerRect({x:NaN,y:0,width:1,height:1},FRAME),/finite/);
});

test('above and below mean higher and lower on screen (upward-positive scene space)',()=>{
 const scene=createScene({frame:FRAME,items:[item('A',-1,-3,2,1),item('B',-1,2,3,1.5)]});
 const [a,b]=['A','B'].map(scene.ref);
 const out=scene.add(above(a,b,{gap:.25}));
 assert.ok(out.ok,out.message);
 const {A,B}=out.rects;
 assert.ok(A.y>=B.y+B.height+.25-1e-6,'A sits above B on screen');
 assert.ok(scene.add(below(a,b,{gap:.1})).reason==='infeasible');
 assert.deepEqual(Object.keys(scene.rects).sort(),['A','B']);
 nearRect(scene.rects.A,A);
});

test('asymmetric sizes keep their own corner when converted',()=>{
 const scene=createScene({frame:FRAME,items:[item('wide',-5,-1,4,1),item('tall',2,-3,1,3)]});
 const out=scene.add(alignLeft([scene.ref('wide'),scene.ref('tall')]));
 assert.ok(out.ok);
 near(out.rects.wide.x,out.rects.tall.x);
 near(out.rects.wide.width,4);near(out.rects.tall.height,3);
});

test('measured width and height are required: a rule that fights them is rejected and explained',()=>{
 const scene=createScene({frame:FRAME,items:[item('A',-1,0,2,1),item('B',3,0,2,1)]});
 const before=scene.rects,bad=scene.add(atLeast(scene.ref('A').width,5,{name:'wider'}));
 assert.equal(bad.ok,false);assert.equal(bad.reason,'infeasible');assert.equal(bad.category,'conflict');assert.equal(bad.outcome,'rejected');
 assert.ok(bad.conflict.rules.some(r=>r.name==='wider'));
 assert.ok(bad.conflict.rules.some(r=>r.name==='size:width'));
 assert.deepEqual(scene.rects,before);
});

test('small scene units work with no pixel defaults',()=>{
 const frame={x:-0.1,y:-0.05,width:0.2,height:0.1};
 const scene=createScene({frame,items:[item('a',-0.05,0,0.04,0.01),item('b',-0.05,0,0.04,0.01)]});
 const out=scene.add(below(scene.ref('b'),scene.ref('a'),{gap:0.005}));
 assert.ok(out.ok,out.message);
 near(out.rects.a.y-(out.rects.b.y+out.rects.b.height),0.005,1e-7);
 nearRect({...out.rects.a,x:0,y:0},{x:0,y:0,width:0.04,height:0.01});
});

test('input checks: spaces, degenerate sizes, duplicates, nesting and limits',()=>{
 const make=items=>()=>createScene({frame:FRAME,items});
 const fails=(fn,reason,category)=>{try{fn();assert.fail('expected a throw');}catch(e){assert.equal(e.reason,reason);assert.equal(e.category,category);}};
 fails(make([item('a',0,0,1,1,{space:{name:'frame',units:'px',origin:'top-left',yAxis:'down'}})]),'space-mismatch','invalid');
 assert.ok(make([item('a',0,0,1,1,{space:{name:'camera',units:'scene',origin:'center',yAxis:'up'}})])());
 fails(make([item('a',0,0,0,1)]),'degenerate-size','invalid');
 fails(make([item('a',0,0,1,1),item('a',2,0,1,1)]),'duplicate-id','invalid');
 fails(make([item('g',0,0,3,3,{children:['c']}),item('c',0,0,1,1,{parent:'g'})]),'nested-targets','invalid');
 fails(make(Array.from({length:17},(_,i)=>item('n'+i,i*.5-4,0,.4,.4))),'limit-exceeded','conflict');
 fails(make([item('a',0,0,100,1)]),'infeasible','conflict');
 assert.ok(make([item('a',0,0,1,1,{rect:{ok:true,rect:{x:0,y:0,width:1,height:1}}})])());
});

test('stale and foreign references are rejected; removal drops rules and keeps old refs invalid',()=>{
 const one=createScene({frame:FRAME,items:[item('A',-3,0,1,1),item('B',0,0,1,1),item('C',3,0,1,1)]});
 const other=createScene({frame:FRAME,items:[item('A',-3,0,1,1),item('B',0,0,1,1)]});
 assert.throws(()=>one.add(rightOf(one.ref('B'),other.ref('A'))),/different layouts/);
 const refB=one.ref('B');
 const added=one.add(rightOf(refB,one.ref('A'),{gap:.5}));assert.ok(added.ok);
 assert.ok(one.delete('B').ok);
 assert.throws(()=>one.ref('B'),/Unknown id B/);
 assert.equal(one.add(rightOf(refB,one.ref('A'))).category,'missing');
 assert.deepEqual(one.ids,['A','C']);
 const inserted=one.insert(item('B',0,0,2,2));
 assert.ok(inserted.ok);assert.equal(one.add(rightOf(refB,one.ref('A'))).ok,false,'a reused id is a new object');
 assert.equal(one.insert(item('B',1,1,1,1)).reason,'duplicate-id');
 assert.equal(one.insert(item('Z',1,1,100,1)).reason,'infeasible');
 assert.equal(one.has('Z'),false);assert.deepEqual(one.ids.sort(),['A','B','C']);
 assert.equal(one.delete('nope').reason,'unknown-id');
 for(const id of one.ids)near(one.rects[id].width,{A:1,B:2,C:1}[id]);
});

test('simulate never commits and a failed transaction rolls back',()=>{
 const scene=createScene({frame:FRAME,items:[item('A',-1,-3,2,1),item('B',-1,2,3,1.5)]});
 const before=scene.rects;
 const sim=scene.simulate(s=>s.add(above(s.ref('A'),s.ref('B'),{gap:.5})));
 assert.ok(sim.ok);assert.ok(sim.rects.A.y>before.A.y);assert.deepEqual(scene.rects,before);
 const failed=scene.transaction(s=>{s.add(above(s.ref('A'),s.ref('B')));s.add(below(s.ref('A'),s.ref('B')));});
 assert.equal(failed.ok,false);assert.equal(failed.reason,'infeasible');assert.ok(failed.conflict.rules.length>=2);
 assert.deepEqual(scene.rects,before);
});

test('pins are required, released by handle, and a contradictory pin is rejected with an explanation',()=>{
 const scene=createScene({frame:FRAME,items:[item('A',-1,0,2,1),item('B',-1,-2,2,1)]});
 assert.ok(scene.add(above(scene.ref('A'),scene.ref('B'),{gap:.5,name:'order'})).ok);
 const pinB=scene.pin('B',{x:1,y:1});
 assert.ok(pinB.ok);nearRect(pinB.rects.B,{x:1,y:1,width:2,height:1});
 assert.ok(pinB.rects.A.y>=2.5-1e-6);
 const bad=scene.pin('A',{y:-3});
 assert.equal(bad.ok,false);assert.equal(bad.reason,'infeasible');
 const names=bad.conflict.rules.map(r=>r.name);
 assert.ok(names.includes('pin:A')&&names.includes('pin:B')&&names.includes('order'),names.join());
 nearRect(scene.rects.B,{x:1,y:1,width:2,height:1});
 assert.ok(scene.remove(pinB.handle).ok);
 assert.equal(scene.pin('A',{y:1,bottom:2}).reason,'invalid-input');
 assert.equal(scene.pin('A',{middle:1}).reason,'invalid-input');
 const centered=scene.pin('A',{centerX:0,centerY:0});assert.ok(centered.ok);
 near(centered.rects.A.x+1,0);near(centered.rects.A.y+.5,0);
});

test('edit moves a minimum corner, reports adjusted when a rule limits it, and refuses size edits',()=>{
 const scene=createScene({frame:FRAME,items:[item('A',-1,0,2,1)]});
 const ok=scene.edit('A',{x:2,y:1});
 assert.ok(ok.ok);assert.equal(ok.outcome,'applied');nearRect(ok.rects.A,{x:2,y:1,width:2,height:1});
 const limited=scene.edit('A',{x:100});
 assert.ok(limited.ok);assert.equal(limited.outcome,'adjusted');near(limited.accepted.x,FRAME.x+FRAME.width-2);
 assert.equal(scene.edit('A',{width:3}).reason,'invalid-input');
 assert.equal(scene.edit('Q',{x:1}).reason,'unknown-id');
});

test('contain, cover and spacing rules work in scene terms',()=>{
 const scene=createScene({frame:FRAME,items:[item('A',-6,-3,1,1),item('B',0,0,1,1),item('C',5,3,1,1)]});
 const [a,b,c]=['A','B','C'].map(scene.ref);
 let out=scene.add(equalGaps([a,b,c],{axis:'x'}),scene.contain('B',{x:-1,y:-1,width:2,height:2}));
 assert.ok(out.ok,out.message);
 const {A,B,C}=out.rects;
 near(B.x-(A.x+A.width),C.x-(B.x+B.width));
 assert.ok(A.x<B.x&&B.x<C.x);
 out=scene.add(distributeCenters([c,b,a],{axis:'y'}));
 assert.ok(out.ok,out.message);
 near(out.rects.C.y+.5-(out.rects.B.y+.5),out.rects.B.y-out.rects.A.y);
 const cover=createScene({frame:FRAME,items:[item('bg',0,0,6,4)]}).add(...[]);
 assert.equal(cover.ok,false);
 const s2=createScene({frame:FRAME,items:[item('bg',0,0,6,4)]});
 const res=s2.add(s2.cover('bg',{x:-2,y:-1,width:4,height:2}));
 assert.ok(res.ok);assert.ok(res.rects.bg.x<=-2+1e-6&&res.rects.bg.x+6>=2-1e-6);
 assert.throws(()=>equalGaps([a,b]),/three/);
});

test('plan is pure and apply is atomic: stale, missing, infeasible and failed writes do not mutate the scene',()=>{
 const scene=createScene({frame:FRAME,items:[
  item('A',-1,-3,2,1,{z:3,rotation:.5,scale:2}),item('G',-1,0,3,1.5,{children:['G.child']}),item('F',4,0,1,1,{movable:false})]});
 scene.add(above(scene.ref('A'),scene.ref('G'),{gap:.25}));
 scene.pin('G',{x:-1,y:0});
 const plan=scene.plan();
 assert.ok(plan.ok);assert.deepEqual(plan.moved,['A']);
 const A=plan.items.find(i=>i.id==='A');
 assert.equal(A.z,3);assert.equal(A.rotation,.5);assert.equal(A.scale,2);
 nearRect(A.from,{x:-1,y:-3,width:2,height:1});assert.ok(A.delta.dy>0);
 assert.throws(()=>{plan.items[0].to.x=0;},TypeError);
 const world=new Map([['A',{x:-1,y:-3,width:2,height:1}],['G',{x:-1,y:0,width:3,height:1.5}]]);
 const writes=[];
 const io={measure:id=>world.get(id),write:(id,rect)=>{writes.push(id);world.set(id,rect);}};
 // stale
 world.set('G',{x:-1,y:.5,width:3,height:1.5});
 let out=applyPlan(plan,io);
 assert.equal(out.reason,'stale-measurement');assert.equal(out.category,'missing');assert.deepEqual(writes,[]);
 assert.deepEqual(out.detail.ids,['G']);
 world.set('G',{x:-1,y:0,width:3,height:1.5});
 // missing
 world.delete('G');
 out=applyPlan(plan,io);assert.equal(out.reason,'unknown-id');assert.deepEqual(writes,[]);
 world.set('G',{x:-1,y:0,width:3,height:1.5});
 // a throwing write restores everything already written, including the failing item
 const two=createScene({frame:FRAME,items:[item('A',-1,-3,2,1),item('B',-1,-1,2,1)]});
 two.add(above(two.ref('A'),two.ref('B'),{gap:.25}));two.pin('B',{y:0});
 const p2=two.plan();assert.deepEqual([...p2.moved].sort(),['A','B']);
 const w2=new Map([['A',{x:-1,y:-3,width:2,height:1}],['B',{x:-1,y:-1,width:2,height:1}]]),log=[];
 out=applyPlan(p2,{measure:id=>w2.get(id),write:(id,rect)=>{log.push(id);if(id==='B'&&rect.y!==-1)throw new Error('locked');w2.set(id,rect);}});
 assert.equal(out.ok,false);assert.equal(out.reason,'apply-failed');assert.equal(out.category,'failed');assert.equal(out.detail.restored,true);
 assert.deepEqual(w2.get('A'),{x:-1,y:-3,width:2,height:1});assert.deepEqual(w2.get('B'),{x:-1,y:-1,width:2,height:1});
 // success
 out=applyPlan(plan,io);
 assert.ok(out.ok);assert.deepEqual(out.applied,['A']);assert.deepEqual(writes,['A']);
 nearRect(world.get('A'),A.to);
 // applying again changes nothing: the plan is now stale, so it is refused rather than applied twice
 assert.equal(applyPlan(plan,io).reason,'stale-measurement');
 // an infeasible scene yields a rejected result and no plan to apply
 const bad=scene.add(below(scene.ref('A'),scene.ref('G')));assert.equal(bad.ok,false);
 assert.equal(applyPlan(bad,io).reason,'invalid-input');
});

test('a group is written once; its descendants are carried, not moved again',()=>{
 const scene=createScene({frame:FRAME,items:[item('Group#1',-1,-3,4,2,{children:['Text#2','Dot#3']}),item('Other',-1,1,2,1)]});
 scene.add(above(scene.ref('Group#1'),scene.ref('Other'),{gap:.5}));
 const plan=scene.plan(),g=plan.items.find(i=>i.id==='Group#1');
 assert.deepEqual(g.carries,['Text#2','Dot#3']);
 const world=new Map(plan.items.map(i=>[i.id,{...i.from}])),writes=[];
 const out=applyPlan(plan,{measure:id=>world.get(id),write:(id,rect)=>{writes.push(id);world.set(id,rect);}});
 assert.ok(out.ok);assert.equal(writes.filter(id=>id==='Group#1').length,1);assert.ok(!writes.some(id=>id.includes('#2')));
});

test('a safe region smaller than the frame is the container: outside items move in, sizes never shrink',()=>{
 const scene=createScene({frame:FRAME,safe:{x:-5,y:-3,width:10,height:6},items:[item('A',-6,0,2,1)]});
 const r=scene.rects.A;assert.ok(r.x>=-5-1e-6);near(r.width,2);
 const plan=scene.plan();assert.ok(plan.moved.includes('A'));assert.deepEqual(plan.diagnostics,[]);
});
