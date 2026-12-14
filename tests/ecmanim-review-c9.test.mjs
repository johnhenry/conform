// Regression tests for the review of PR #45 (probes from the reviewer, then one test per finding).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBinding,createComposition,createTimeline,createTrack,createVariantScene,createVariantSelector,planLabelMotion,measureMotion,checkClearance,motionPaths,
 bakePlacements,createBakedTrack,mergeBakes,editBake,rebake,unbake,compareBake,bakeBinding,createBakeStore} from '../extensions/ecmanim.mjs';
import {rightOf,below,above} from '../model/recipes.mjs';

const R=(x,y,width,height)=>({x,y,width,height});
const FRAME=R(-7,-4,14,8);
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const prob=t=>({frame:FRAME,stamp:{time:t,frameIndex:t*30},items:[{id:'L',rect:R(0,0,1,1),movable:true}]});
const src={fingerprint:'s'},slv={fingerprint:'x'};

// ---- B1: no Node-only globals -------------------------------------------------------------------------------------------------------------------------
test('B1 planLabelMotion runs where there is no process global',()=>{
 const samples=[0,1,2].map(t=>({time:t/30,labels:[{id:'L',rect:R(0,0,1,.4),anchor:{x:0,y:0}}]}));
 const saved=globalThis.process;
 let r;
 try{delete globalThis.process;r=planLabelMotion({frame:FRAME,samples});}finally{globalThis.process=saved;}
 assert.equal(r.ok,true);assert.equal(typeof r.metrics.heapDelta,'number');
});

// ---- B2: time in the cache key -----------------------------------------------------------------------------------------------------------------------
test('B2 a rule that reads ctx.time is not served from the cache at another time',()=>{
 const b=createBinding({rules:{follow:(s,ctx)=>s.pinRules('L',{x:ctx.time},{name:'follow'})}});
 near(b.evaluate(prob(0)).placements[0].rect.x,0);
 near(b.evaluate(prob(2)).placements[0].rect.x,2);
 near(b.evaluate(prob(0)).placements[0].rect.x,0);
 assert.equal(b.stats.solves,2,'t=0 again is a cache hit');
 const c=createBinding({solve:(p,ctx)=>({ok:true,placements:[{id:'L',rect:R(ctx.time,0,1,1)}]})});
 near(c.evaluate(prob(0)).placements[0].rect.x,0);near(c.evaluate(prob(3)).placements[0].rect.x,3);
});
test('B2 timeIndependent opts out for pure measurement-driven rules',()=>{
 const b=createBinding({timeIndependent:true,rules:{follow:s=>s.pinRules('L',{x:1},{name:'follow'})}});
 b.evaluate(prob(0));b.evaluate(prob(2));
 assert.equal(b.stats.solves,1);assert.equal(b.stats.skipped,1);
});
test('B2 bakeBinding evaluates every sample, so a time-driven rule bakes its motion',()=>{
 const b=createBinding({rules:{follow:(s,ctx)=>s.pinRules('L',{x:ctx.time},{name:'follow'})}});
 const r=bakeBinding(b,{times:[0,1,2],problemAt:t=>({frame:FRAME,items:[{id:'L',rect:R(0,0,1,1),movable:true}]}),source:src});
 assert.equal(r.ok,true);
 assert.deepEqual(r.bake.tracks.L.rects.map(x=>x[0]),[0,1,2]);
});

// ---- 3: accept uses the stored copy ------------------------------------------------------------------------------------------------------------------
test('3 accept ignores a forged blocked or base on the caller\'s candidate',()=>{
 const items=[{id:'Title',rect:R(-3,-3,6,1)},{id:'Body',rect:R(-3,-1,6,9)}];
 const wrap=[{id:'Body',name:'wrapped',rect:R(-3,-1,6,5),policy:'reflow'}];
 const comp=createComposition({frame:FRAME,items,repairs:{wrap}});
 const c=comp.suggest().candidates[0];
 assert.equal(c.blocked,'not-approved');
 const r=comp.accept({...c,blocked:undefined,available:true});
 assert.equal(r.ok,false);assert.equal(r.reason,'not-approved');
 const comp2=createComposition({frame:FRAME,items,repairs:{wrap,approve:['reflow']}});
 const c2=comp2.suggest().candidates[0];
 comp2.remeasure([{id:'Title',rect:R(-3,-3.5,6,1)}]);
 const r2=comp2.accept({...c2,base:comp2.revision});
 assert.equal(r2.ok,false);assert.equal(r2.reason,'stale-candidate');
});

// ---- 4: overlapping transitions ----------------------------------------------------------------------------------------------------------------------
test('4 overlapping timeline transitions blend from the in-progress value, with no jump',()=>{
 const items=[{id:'A',rect:R(-1,-1,1,1)},{id:'B',rect:R(2,2,1,1)}];
 const tl=createTimeline({frame:FRAME,items,arrangements:{
  beside:s=>rightOf(s.ref('B'),s.ref('A'),{gap:1}),under:s=>below(s.ref('B'),s.ref('A'),{gap:1}),over:s=>above(s.ref('B'),s.ref('A'),{gap:1})},
  schedule:[{at:0,arrangement:'beside'},{at:1,arrangement:'under',transition:{duration:2}},{at:2,arrangement:'over',transition:{duration:1}}]});
 for(const t of [1,2,3]){const j=tl.jumpAt(t);assert.equal(j.ok,true);assert.ok(j.jump<1e-3,`jump at ${t}: ${j.jump}`);}
 // after both transitions end the result is the last arrangement exactly
 const end=tl.evaluate(3.5),over=createTimeline({frame:FRAME,items,arrangements:{over:s=>above(s.ref('B'),s.ref('A'),{gap:1})},schedule:[{at:0,arrangement:'over'}]}).evaluate(3.5);
 near(end.rects.B.x,over.rects.B.x);near(end.rects.B.y,over.rects.B.y);
});

// ---- 5: easings and jumps -----------------------------------------------------------------------------------------------------------------------------
test('5 a custom easing must start at 0 and end at 1',()=>{
 assert.throws(()=>createTrack([{t:0,value:0,easing:p=>Math.sin(p*Math.PI)},{t:1,value:10}]),e=>e.reason==='invalid-input'&&/easing/.test(e.message));
 assert.throws(()=>createTrack([{t:0,value:0,easing:p=>p+.2},{t:1,value:10}]),e=>e.reason==='invalid-input');
 assert.doesNotThrow(()=>createTrack([{t:0,value:0,easing:p=>p*p*(3-2*p)},{t:1,value:10}]));
 assert.throws(()=>createTimeline({frame:FRAME,items:[],arrangements:{a:()=>[]},schedule:[{at:0,arrangement:'a',transition:{duration:1,easing:p=>p*.5}}]}),e=>e.reason==='invalid-input');
});
test('5 forward and reverse agree on both sides of a jump next to a hold',()=>{
 const fwd=createTrack([{t:0,value:0,easing:'hold'},{t:1,value:5},{t:1,value:8,easing:'easeIn'},{t:3,value:2}]);
 const rev=fwd.reverse();
 const other={left:'right',right:'left'};
 for(const t of [0,.5,.999,1,1.001,2,2.5,2.999,3])for(const side of ['left','right'])
  near(fwd.value(t,{side}),rev.value(3-t,{side:other[side]}),1e-9);
 near(fwd.value(1,{side:'left'}),0);near(fwd.value(1,{side:'right'}),8);
 const stp=createTrack([{t:0,value:0,easing:'step'},{t:1,value:5},{t:2,value:6}]);
 const srev=stp.reverse();
 for(const t of [0,.5,1,1.5,2])for(const side of ['left','right'])near(stp.value(t,{side}),srev.value(2-t,{side:other[side]}),1e-9);
});
test('5 inverse: the ambiguity flag is per answer, and a tangent root is found',()=>{
 const one=createTrack([{t:0,value:0},{t:1,value:1,easing:'backOut'},{t:2,value:2}]).inverse(.5);
 assert.equal(one.ambiguous,false);
 const f=p=>p+.5*Math.sin(Math.PI*p),p0=Math.acos(-1/(.5*Math.PI))/Math.PI;
 const tr=createTrack([{t:0,value:0,easing:f},{t:1,value:10}]);
 const r=tr.inverse(10*f(p0));
 assert.ok(r.times.some(t=>Math.abs(t-p0)<1e-3),`tangent at ${p0}: ${JSON.stringify(r.times)}`);
 assert.equal(r.ambiguous,false);
});

// ---- 6: override rollback -----------------------------------------------------------------------------------------------------------------------------
test('6 a failed override restores the previous override',()=>{
 const items=[{id:'A',rect:R(-1,-1,1,1)},{id:'B',rect:R(2,2,1,1)}];
 const vs=createVariantScene({frame:FRAME,items,variants:[{id:'wide',when:{aspect:{gte:1}},rules:s=>rightOf(s.ref('B'),s.ref('A'),{gap:.5})},
  {id:'tall',when:{aspect:{lt:1}},rules:s=>below(s.ref('B'),s.ref('A'),{gap:.5})},{id:'bad',when:{aspect:{eq:99}},rules:s=>rightOf(s.ref('B'),s.ref('A'),{gap:100})}]});
 vs.update({width:1920,height:1080});
 assert.equal(vs.override('tall').ok,true);
 assert.equal(vs.override('bad').ok,false);
 assert.equal(vs.update({width:1920,height:1080}).variant,'tall');
 assert.equal(vs.selector.overridden,'tall');
});

// ---- 7: bakeBinding leaves the binding alone ----------------------------------------------------------------------------------------------------------
const bindingProblem=t=>({frame:FRAME,stamp:{time:t},items:[{id:'L',rect:R(t,0,1,1),movable:true}]});
test('7 bakeBinding does not touch the live binding',()=>{
 const b=createBinding({pins:{L:{x:1}}});
 let calls=0;b.observe('L',()=>calls++);
 const before={stats:b.stats,pose:b.snapshot().pose,last:b.lastResult,retained:b.retained};
 const r=bakeBinding(b,{times:[0,1,2],problemAt:bindingProblem,source:src});
 assert.equal(r.ok,true);
 assert.equal(calls,0);assert.deepEqual(b.stats,before.stats);assert.equal(b.snapshot().pose,before.pose);assert.equal(b.lastResult,before.last);assert.deepEqual(b.retained,before.retained);
 near(r.bake.tracks.L.rects.at(-1)[0],1);
});
test('7 a paused or held binding bakes the constrained values',()=>{
 const b=createBinding({pins:{L:{x:1}}});b.pause();
 const r=bakeBinding(b,{times:[0,2],problemAt:bindingProblem,source:src});
 near(r.bake.tracks.L.rects.at(-1)[0],1);
 assert.equal(b.paused,true);
 const h=createBinding({pins:{L:{x:1}}});h.hold();
 near(bakeBinding(h,{times:[0,2],problemAt:bindingProblem,source:src}).bake.tracks.L.rects.at(-1)[0],1);
});

// ---- 8: rebake and edits ------------------------------------------------------------------------------------------------------------------------------
test('8 rebake reports discarded edits, or keeps them on request',()=>{
 const make=()=>bakePlacements({times:[0,1],solveAt:t=>({A:R(t,0,1,1)}),source:src,solver:slv,authoring:{a:1}});
 const e=editBake(make().bake,{id:'A',time:.5,rect:R(9,9,1,1)});
 const solveAt=t=>({A:R(t,0,1,1)});
 const rb=rebake(e.bake,{solveAt});
 assert.equal(rb.ok,true);assert.deepEqual(rb.discarded,e.bake.edits);assert.equal(rb.bake.edits,undefined);
 const kept=rebake(e.bake,{solveAt,keepEdits:true});
 assert.deepEqual(kept.discarded,[]);assert.equal(kept.bake.edits.length,1);
 near(createBakedTrack(kept.bake).at(.5).rects.A.x,9);
 assert.deepEqual(rebake(make().bake,{solveAt}).discarded,[]);
 const store=createBakeStore();store.bake({times:[0,1],solveAt,source:src,solver:slv});
 assert.deepEqual(store.rebake({solveAt}).discarded,[]);
});

// ---- 9: existence windows and cuts ---------------------------------------------------------------------------------------------------------------------
const A0=R(0,0,1,1);
test('9 a baked track omits an object before it appears, after it leaves and while it is gone',()=>{
 const b=bakePlacements({samples:[{time:0,rects:{A:A0}},{time:1,rects:{A:A0,B:R(5,0,1,1)}},{time:2,rects:{A:A0}},{time:3,rects:{A:A0,B:R(9,0,1,1)}}],source:src,solver:slv});
 const t=createBakedTrack(b.bake);
 assert.equal(t.at(0).rects.B,undefined);assert.equal(t.at(.5).rects.B,undefined);
 near(t.at(1).rects.B.x,5);
 for(const x of [1.5,2,2.5])assert.equal(t.at(x).rects.B,undefined,`B is gone at ${x}`);
 near(t.at(3).rects.B.x,9);
 assert.equal(t.at(4).rects.A,undefined,'nothing exists after the last sample');
 assert.ok(t.at(2).absent.includes('B'));
 const written=[];t.apply(2,{write:(id)=>written.push(id)});assert.deepEqual(written,['A']);
 const kf=bakePlacements({samples:[{time:0,rects:{A:A0}},{time:1,rects:{A:A0,B:R(5,0,1,1)}},{time:2,rects:{A:A0}},{time:3,rects:{A:A0,B:R(9,0,1,1)}}],mode:'keyframes',source:src,solver:slv});
 const k=createBakedTrack(kf.bake);for(const x of [.5,1.5,2,2.5,3])assert.equal(k.at(x).rects.B?.x,t.at(x).rects.B?.x);
});
test('9 a cut holds the old pose until the cut and never interpolates across it',()=>{
 const samples=[{time:0,rects:{A:R(0,0,1,1)}},{time:1,rects:{A:R(1,0,1,1)}},{time:2,rects:{A:R(10,0,1,1)},cut:true},{time:3,rects:{A:R(11,0,1,1)}}];
 for(const mode of ['frames','keyframes']){
  const t=createBakedTrack(bakePlacements({samples,mode,source:src,solver:slv}).bake);
  near(t.at(.5).rects.A.x,.5);near(t.at(1.5).rects.A.x,1);near(t.at(1.999).rects.A.x,1);near(t.at(2).rects.A.x,10);near(t.at(2.5).rects.A.x,10.5);
 }
 const viaOption=createBakedTrack(bakePlacements({times:[0,1,2,3],solveAt:t=>({A:R([0,1,10,11][t],0,1,1)}),cuts:[2],source:src,solver:slv}).bake);
 near(viaOption.at(1.5).rects.A.x,1);
 const m=mergeBakes([bakePlacements({samples:[{time:0,rects:{A:A0}},{time:1,rects:{A:A0}}],source:src,solver:slv}).bake,bakePlacements({samples:[{time:3,rects:{A:R(4,0,1,1)}},{time:4,rects:{A:R(4,0,1,1)}}],source:src,solver:slv}).bake]);
 assert.equal(createBakedTrack(m.bake).at(2).rects.A,undefined,'nothing exists between two merged runs');
});
test('9 motionPaths marks cuts and gaps, and checkClearance respects them',()=>{
 const plan={samples:[
  {time:0,status:'placed',placements:[{id:'A',rect:R(0,0,1,1)},{id:'B',rect:R(-5,0,1,1)}]},
  {time:1,status:'placed',placements:[{id:'A',rect:R(0,0,1,1)},{id:'B',rect:R(-5,0,1,1)}]},
  {time:2,status:'cut',cut:true,placements:[{id:'A',rect:R(0,0,1,1)},{id:'B',rect:R(5,0,1,1)}]},
  {time:3,status:'placed',placements:[{id:'A',rect:R(0,0,1,1)}]},
  {time:4,status:'placed',placements:[{id:'A',rect:R(0,0,1,1)},{id:'B',rect:R(8,0,1,1)}]}]};
 const paths=motionPaths(plan);
 assert.equal(paths.B[2].cut,true);assert.equal(paths.B[3].gap,true);assert.equal(paths.A.some(k=>k.gap),false);assert.deepEqual(paths.A.map(k=>!!k.cut),[false,false,true,false,false],'a cut applies to every label present on both sides');
 const r=checkClearance({paths:{B:paths.B},obstacles:[{id:'W',rect:R(0,0,1,1)}]});
 assert.equal(r.continuous.clear,true,'no interpolation across the cut or the gap');
 assert.equal(r.sampled.every(s=>!s.seen),true);
});
test('9 checkClearance only judges times when both objects exist',()=>{
 // A leaves at t=1; B appears at t=2 on A's last spot
 const r=checkClearance({paths:{A:[{time:0,rect:R(0,0,1,1)},{time:1,rect:R(0,0,1,1)}],B:[{time:2,rect:R(0,0,1,1)},{time:3,rect:R(0,0,1,1)}]}});
 assert.equal(r.ok,true);assert.deepEqual(r.continuous.collisions,[]);
 // while both exist a collision is still found
 const hit=checkClearance({paths:{A:[{time:0,rect:R(0,0,1,1)},{time:2,rect:R(0,0,1,1)}],B:[{time:1,rect:R(.5,0,1,1)},{time:3,rect:R(.5,0,1,1)}]}});
 assert.equal(hit.ok,false);assert.ok(hit.continuous.collisions[0].from>=1-1e-9&&hit.continuous.collisions[0].to<=2+1e-9);
 // a path obstacle exists only inside its window; a plain rectangle always does
 const wall=checkClearance({paths:{A:[{time:0,rect:R(0,0,1,1)},{time:4,rect:R(0,0,1,1)}]},obstacles:[{id:'W',path:[{time:1,rect:R(0,0,1,1)},{time:2,rect:R(0,0,1,1)}]}]});
 assert.equal(wall.ok,false);assert.ok(wall.continuous.collisions[0].from>=1-1e-9&&wall.continuous.collisions[0].to<=2+1e-9);
 assert.equal(checkClearance({paths:{A:[{time:0,rect:R(0,0,1,1)},{time:4,rect:R(0,0,1,1)}]},obstacles:[{id:'W',rect:R(0,0,1,1)}]}).ok,false);
});

// ---- 10: binding simulate / transaction ---------------------------------------------------------------------------------------------------------------
test('10 simulate and transaction refuse async callbacks and expire the api',()=>{
 const b=createBinding({});b.evaluate(prob(0));
 for(const run of [fn=>b.simulate(fn),fn=>b.transaction(fn)]){
  const r=run(async api=>{await null;api.pin('L',{x:3});});
  assert.equal(r.ok,false);assert.equal(r.reason,'invalid-input');assert.equal(r.category,'invalid');
  const t=run(api=>api.pin('L',{x:3})&&new Promise(()=>{}));
  assert.equal(t.ok,false);
 }
 assert.deepEqual(b.snapshot().pins,{});
 let kept;
 b.simulate(api=>{kept=api;api.pin('L',{x:2});});
 assert.throws(()=>kept.pin('L',{x:3}),/no longer valid/);
 assert.throws(()=>kept.rules(),/no longer valid/);
 assert.deepEqual(b.snapshot().pins,{});
});

// ---- 12: hold maps to the hook's freeze ---------------------------------------------------------------------------------------------------------------
test('12 hold and unhold freeze and unfreeze the attached hook; dispose survives a throwing detach',()=>{
 const calls=[];
 const fake=()=>({pause:()=>calls.push('pause'),resume:()=>calls.push('resume'),freeze:()=>calls.push('freeze'),unfreeze:()=>calls.push('unfreeze'),detach:()=>{calls.push('detach');throw new Error('boom');}});
 const b=createBinding({});
 b.attach(fake,{},{});
 b.hold();b.unhold();
 assert.deepEqual(calls,['freeze','unfreeze']);
 const c=createBinding({});c.attach(fake,{},{});
 assert.doesNotThrow(()=>c.dispose());assert.equal(c.disposed,true);assert.deepEqual(c.retained,{rules:0,pins:0,observers:0,cache:0,problem:0,hook:0,parameters:0});
 assert.doesNotThrow(()=>c.dispose());
});

// ---- #18: diff summaries --------------------------------------------------------------------------------------------------------------------------------
test('#18 repair candidates and accept results carry a diff summary next to the ops',()=>{
 const comp=createComposition({frame:FRAME,items:[{id:'A',rect:R(0,0,2,1)},{id:'B',rect:R(1,0,2,1)}]});
 const c=comp.suggest().candidates[0];
 assert.ok(Array.isArray(c.ops)&&c.ops.length);
 assert.equal(c.changes.ok,true);assert.equal(c.changes.empty,false);assert.ok(c.changes.paths.length>0);assert.ok(c.changes.values.length>0);
 const a=comp.accept(c);
 assert.equal(a.ok,true);assert.equal(a.changes.ok,true);assert.ok(a.changes.paths.length>0);
});

// ---- nits ----------------------------------------------------------------------------------------------------------------------------------------------------
test('nit variant successes say `basis`, never `reason`',()=>{
 const s=createVariantSelector({variants:[{id:'wide',when:{aspect:{gte:1}}}]});
 const d=s.select({width:2,height:1});
 assert.equal(d.ok,true);assert.equal(d.basis,'matched');assert.equal('reason' in d,false);
 s.override('wide');assert.equal(s.select({width:1,height:1}).basis,'manual');
 const vs=createVariantScene({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)}],variants:[{id:'wide',when:{aspect:{gte:1}}}]});
 const u=vs.update({width:2,height:1});assert.equal(u.decision.basis,'matched');assert.equal('reason' in u,false);
 assert.equal(vs.override('wide').decision.basis,'manual');
 const none=createVariantSelector({variants:[{id:'wide',when:{aspect:{gte:5}}}],fallback:'reject'}).peek({width:1,height:1});
 assert.equal(none.reason,'no-match');
});
test('nit an infeasible inspection says outcome rejected',()=>{
 const comp=createComposition({frame:FRAME,items:[{id:'Big',rect:R(0,0,20,1)}]});
 const r=comp.inspect();assert.equal(r.ok,false);assert.equal(r.outcome,'rejected');assert.equal(r.reason,'infeasible');
});
test('nit BakedTrack.step after a seek visits the next frame',()=>{
 const b=bakePlacements({samples:[{time:0,rects:{A:R(0,0,1,1)}},{time:.5,rects:{A:R(1,0,1,1)}},{time:1,rects:{A:R(2,0,1,1)}}],source:src,solver:slv});
 const tr=createBakedTrack(b.bake);
 tr.seek(.25);assert.equal(tr.step(1).time,.5);
 tr.seek(.75);assert.equal(tr.step(-1).time,.5);
 tr.seek(.75);assert.equal(tr.step(1).time,1);
 tr.seek(.5);assert.equal(tr.step(1).time,1);assert.equal(tr.step(-2).time,0);
});
test('nit measureMotion counts a reversal only when the step back undoes most of the previous step',()=>{
 const at=x=>R(x,0,1,1);
 const mk=xs=>xs.map((x,i)=>({time:i/30,placements:[{id:'L',rect:at(x)}]}));
 assert.equal(measureMotion(mk([0,1,.6])).jitter,0,'a step back of 0.4 against 1 is not most of it');
 assert.equal(measureMotion(mk([0,1,.5])).jitter,1,'half is the threshold');
 assert.equal(measureMotion(mk([0,1,0])).jitter,1);
});
test('nit replaceContent without a rectangle is invalid-input and changes nothing',()=>{
 const vs=createVariantScene({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)}],variants:[]});
 vs.update({width:2,height:1});
 for(const next of [[{id:'A'}],[{id:'New'}],[{id:'A',rect:{x:0}}]]){
  const r=vs.replaceContent(next);assert.equal(r.ok,false);assert.equal(r.reason,'invalid-input');assert.equal(r.category,'invalid');
 }
 assert.deepEqual(vs.rects.A,A0);
});
test('nit mergeBakes keeps every merged bake\'s edits',()=>{
 const mk=(id,x)=>bakePlacements({times:[0,1],solveAt:()=>({[id]:R(x,0,1,1)}),source:src,solver:slv}).bake;
 const a=editBake(mk('A',0),{id:'A',time:.5,rect:R(3,3,1,1)}).bake,b=editBake(mk('B',1),{id:'B',time:.5,rect:R(4,4,1,1)}).bake;
 const m=mergeBakes([a,b]);
 assert.equal(m.ok,true);assert.deepEqual(m.bake.edits.map(e=>e.id).sort(),['A','B']);
 const t=createBakedTrack(m.bake);near(t.at(.5).rects.A.x,3);near(t.at(.5).rects.B.x,4);
});
test('nit allowOverlap validates its arguments',()=>{
 const comp=createComposition({frame:FRAME,items:[{id:'A',rect:R(0,0,1,1)},{id:'B',rect:R(5,0,1,1)}]});
 for(const args of [[],['A'],['A',3],[null,'B'],['A','Nope']]){const r=comp.allowOverlap(...args);assert.equal(r.ok,false,JSON.stringify(args));assert.ok(['invalid-input','unknown-target'].includes(r.reason));}
 assert.equal(comp.allowOverlap('A','B').ok,true);assert.equal(comp.allowOverlap('*','B').ok,true);
});
test('nit toJSON keeps dropped items so a reloaded composition restores',()=>{
 const items=[{id:'A',rect:R(0,0,2,1)},{id:'B',rect:R(1,0,2,1)}];
 const comp=createComposition({frame:FRAME,items,repairs:{drop:['B']}});
 const drop=comp.suggest({limit:20}).candidates.find(c=>c.kind==='drop');
 assert.ok(drop);assert.equal(comp.accept(drop).ok,true);
 const json=JSON.parse(JSON.stringify(comp.toJSON()));
 assert.ok(json.items.some(i=>i.id==='B'),'the dropped item is kept');assert.deepEqual(json.dropped,['B']);
 const back=createComposition(json);
 assert.deepEqual(back.inspect().rects,comp.inspect().rects);
 assert.equal(back.restore().ok,false,'nothing to restore in a fresh composition');
});

// ---- ecmanim#216: ordering only between labels that overlap on the other axis -----------------------------------------------------------------------
import {createTopLeftSolver,createLabelPlacer} from '../extensions/ecmanim.mjs';
const tiles=(xs,y=1)=>xs.map((x,i)=>({id:`T${i}`,rect:R(x,y,2,1)}));
const anchorsOf=items=>Object.fromEntries(items.map(i=>[i.id,{x:i.rect.x,y:i.rect.y+.5}]));
test('a row of tiles anchored at one y stays a row (no staircase)',()=>{
 const items=tiles([1,3.5,6,8.5]);
 const out=createTopLeftSolver()({container:{width:14,height:8},items,rules:{gap:.1,anchors:anchorsOf(items)}});
 assert.equal(out.ok,true,out.message);
 for(const p of out.placements){const t=items.find(i=>i.id===p.id);near(p.rect.x,t.rect.x,1e-6);near(p.rect.y,t.rect.y,1e-6);}
});
test('a column of overlapping labels is still stacked in anchor order, and tied anchors only order when they overlap',()=>{
 const items=[{id:'A',rect:R(1,1,3,1)},{id:'B',rect:R(1,1.2,3,1)},{id:'C',rect:R(1,1.4,3,1)}];
 const out=createTopLeftSolver()({container:{width:14,height:8},items,rules:{gap:.1,anchors:anchorsOf(items)}});
 assert.equal(out.ok,true);
 const ys=['A','B','C'].map(id=>out.placements.find(p=>p.id===id).rect.y);
 assert.ok(ys[1]>=ys[0]+1.1-1e-6&&ys[2]>=ys[1]+1.1-1e-6,JSON.stringify(ys));
 // an explicit axis is honoured: a row ordered along x
 const placer=createLabelPlacer({frame:FRAME,order:{axis:'x'},sides:['above'],labels:[{id:'a',rect:R(0,0,2,1),anchor:{x:0,y:0}},{id:'b',rect:R(0,0,2,1),anchor:{x:.5,y:0}}]});
 const r=placer.place();assert.equal(r.ok,true);
 assert.ok(r.rects.b.x>=r.rects.a.x+2.1-1e-6,'b follows a along x');
 assert.throws(()=>createLabelPlacer({frame:FRAME,stackingAxis:'z'}),e=>e.reason==='invalid-input');
});
