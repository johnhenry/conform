import test from 'node:test';
import assert from 'node:assert/strict';
import {planLabelMotion,measureMotion,checkClearance,motionPaths,checkPlacements} from '../extensions/ecmanim.mjs';

const R=(x,y,width,height)=>({x,y,width,height});
const FRAME=R(-8,-4.5,16,9);
const LBL=R(0,0,1.6,.5);
const sample=(time,labels,extra={})=>({time,labels,...extra});
const stable=plan=>JSON.stringify(plan.samples)+JSON.stringify({...plan.metrics,runtimeMs:0,heapDelta:0});
// a wall that blocks the right side on even samples and the left side on odd ones: every frame is valid, a naive frame-by-frame choice flips
const flicker=(n,dt=1/30)=>Array.from({length:n},(_,i)=>sample(i*dt,[{id:'L',rect:LBL,anchor:{x:0,y:0}}],{obstacles:[i%2===0?{id:'wall',rect:R(.12,-.6,3,1.2)}:{id:'wall',rect:R(-3.12,-.6,3,1.2)}]}));

test('side switches: naive frame-by-frame flips, the planner with switch penalties and lookahead does not',()=>{
 const samples=flicker(12);
 const naive=planLabelMotion({frame:FRAME,samples,strategy:'frame-local',weights:{sideSwitch:0,smooth:0}});
 assert.ok(naive.ok);assert.ok(naive.metrics.sideSwitches>=8,`naive switches ${naive.metrics.sideSwitches}`);
 for(const strategy of ['frame-local','lookahead','sequence']){
  const p=planLabelMotion({frame:FRAME,samples,strategy,window:4});
  assert.ok(p.ok,p.message);
  assert.ok(p.metrics.sideSwitches<=1,`${strategy}: ${p.metrics.sideSwitches} switches`);
  assert.equal(p.metrics.overlapDuration,0,'required readability: every sample is collision free');
  for(const s of p.samples)for(const pl of s.placements)assert.ok(pl.rect.x>=-8-1e-9&&pl.rect.x+pl.rect.width<=8+1e-9);
 }
});

test('strategies: the whole-sequence plan never costs more than frame-local, and sometimes costs less',()=>{
 let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
 let strictlyBetter=0;
 for(let trial=0;trial<10;trial++){
  const samples=Array.from({length:10},(_,i)=>sample(i*.1,[{id:'L',rect:LBL,anchor:{x:(rnd()-.5)*10,y:(rnd()-.5)*5}}],{obstacles:[{id:'w',rect:R((rnd()-.5)*8,(rnd()-.5)*4,2,1.2)}]}));
  const common={frame:FRAME,samples,weights:{sideSwitch:.3,smooth:.05}};
  const local=planLabelMotion({...common,strategy:'frame-local'}),look=planLabelMotion({...common,strategy:'lookahead',window:5}),seq=planLabelMotion({...common,strategy:'sequence'});
  for(const p of [local,look,seq])assert.ok(p.ok,p.message);
  assert.ok(seq.metrics.objective<=local.metrics.objective+1e-9,`trial ${trial}: ${seq.metrics.objective} > ${local.metrics.objective}`);
  assert.ok(seq.metrics.objective<=look.metrics.objective+1e-9);
  if(seq.metrics.objective<local.metrics.objective-1e-6)strictlyBetter++;
 }
 assert.ok(strictlyBetter>=1,'at least one scenario shows the benefit of looking ahead');
});

test('minimum dwell and hysteresis hold a side',()=>{
 const samples=flicker(24,1/30);
 const soft={frame:FRAME,samples,weights:{sideSwitch:0,smooth:0}};
 const free=planLabelMotion({...soft,strategy:'sequence'});
 const dwell=planLabelMotion({...soft,strategy:'sequence',minDwell:.5,weights:{sideSwitch:0,smooth:0,dwell:50}});
 assert.ok(dwell.metrics.sideSwitches<free.metrics.sideSwitches,`${dwell.metrics.sideSwitches} < ${free.metrics.sideSwitches}`);
 const held=planLabelMotion({frame:FRAME,samples,strategy:'frame-local',weights:{sideSwitch:0,smooth:0},hysteresis:5});
 assert.ok(held.metrics.sideSwitches<=1,'a large hysteresis keeps the current side while a switch saves little');
});

test('cuts reset continuity; infeasible intervals hold the last placement; labels may appear and disappear',()=>{
 const wallAll={id:'all',rect:R(-8,-4.5,16,9)};
 const samples=[
  sample(0,[{id:'L',rect:LBL,anchor:{x:-3,y:0}}]),
  sample(.1,[{id:'L',rect:LBL,anchor:{x:-3,y:0}},{id:'M',rect:LBL,anchor:{x:3,y:2}}]),
  sample(.2,[{id:'L',rect:LBL,anchor:{x:-3,y:0}}],{obstacles:[wallAll]}),
  sample(.3,[{id:'L',rect:LBL,anchor:{x:-3,y:0}}],{cut:true}),
  sample(.4,[{id:'M',rect:LBL,anchor:{x:3,y:2}}])
 ];
 const p=planLabelMotion({frame:FRAME,samples,strategy:'lookahead'});
 assert.ok(p.ok,p.message);
 assert.deepEqual(p.samples.map(s=>s.status),['placed','placed','infeasible','cut','placed']);
 assert.deepEqual(p.infeasible,[2]);
 assert.deepEqual(p.samples[2].placements.map(x=>({id:x.id,held:x.held})),[{id:'L',held:true}],'the last placement is held through the interval');
 assert.deepEqual(p.samples[2].placements[0].rect,p.samples[1].placements.find(x=>x.id==='L').rect);
 assert.deepEqual(p.samples[1].placements.map(x=>x.id),['L','M'],'M appears');
 assert.deepEqual(p.samples[4].placements.map(x=>x.id),['M'],'L is gone');
 const dropped=planLabelMotion({frame:FRAME,samples,holdOnInfeasible:false});
 assert.deepEqual(dropped.samples[2].placements,[]);
 assert.equal(p.samples[3].cut,true);
});

test('velocity and acceleration limits are in time units and are reported',()=>{
 const mk=fps=>Array.from({length:Math.round(fps)+1},(_,i)=>sample(i/fps,[{id:'L',rect:LBL,anchor:{x:-6+8*i/fps,y:0}}]));
 for(const fps of [15,30,60]){
  const p=planLabelMotion({frame:FRAME,samples:mk(fps),limits:{speed:10,acceleration:400},strategy:'sequence'});
  assert.ok(p.ok,p.message);
  assert.equal(p.metrics.sideSwitches,0,`smooth motion at ${fps} fps keeps its side`);
  assert.equal(p.metrics.limits.speedExceeded.length,0,`8 units per second is under the 10 limit at ${fps} fps`);
  assert.equal(p.metrics.limits.accelerationExceeded.length,0);
  assert.ok(Math.abs(p.metrics.displacement-8)<1.2,`path length is about 8 units at ${fps} fps, got ${p.metrics.displacement}`);
 }
 const fast=planLabelMotion({frame:FRAME,samples:[sample(0,[{id:'L',rect:LBL,anchor:{x:-6,y:0}}]),sample(.1,[{id:'L',rect:LBL,anchor:{x:6,y:0}}])],limits:{speed:10}});
 assert.ok(fast.metrics.limits.speedExceeded[0].speed>100);
 assert.equal(measureMotion(fast.samples,{limits:{speed:1000}}).limits.speedExceeded.length,0);
});

test('crossing labels and rapidly reversing anchors stay collision free',()=>{
 const samples=Array.from({length:30},(_,i)=>{
  const t=i/30,y=Math.sin(t*Math.PI*2)*1.5;
  return sample(t,[{id:'A',rect:LBL,anchor:{x:-1,y}},{id:'B',rect:LBL,anchor:{x:-1,y:-y}}]);
 });
 for(const strategy of ['frame-local','lookahead','sequence']){
  const p=planLabelMotion({frame:FRAME,samples,strategy,window:5,sides:['right','left']});
  assert.ok(p.ok,p.message);
  assert.equal(p.metrics.overlapDuration,0,strategy);
  for(const s of p.samples){const rects=Object.fromEntries(s.placements.map(x=>[x.id,x.rect]));
   assert.equal(checkPlacements({frame:FRAME,items:s.placements.map(x=>({id:x.id,rect:x.rect}))},rects).ok,true);}
 }
 const zig=Array.from({length:20},(_,i)=>sample(i/30,[{id:'L',rect:LBL,anchor:{x:0,y:i%2?1:-1}}]));
 const p=planLabelMotion({frame:FRAME,samples:zig,strategy:'lookahead'});
 assert.ok(p.metrics.reversals>0,'reversals are counted');assert.ok(p.metrics.jitter>=0);
});

test('budgets, cancellation, determinism and the report',()=>{
 const samples=flicker(10);
 const a=planLabelMotion({frame:FRAME,samples,strategy:'sequence'}),b=planLabelMotion({frame:FRAME,samples,strategy:'sequence'});
 assert.equal(stable(a),stable(b),'same input, same plan, same metrics apart from timings');
 for(const k of ['displacement','jitter','sideSwitches','overlapDuration','runtimeMs','candidates','solves','heapDelta','objective'])assert.ok(k in a.metrics,k);
 assert.ok(a.metrics.runtimeMs>=0&&a.metrics.solves>0);
 const limited=planLabelMotion({frame:FRAME,samples,budget:{solves:6}});
 assert.equal(limited.ok,true);assert.equal(limited.degraded,true);assert.equal(limited.fallback.reason,'budget-exhausted');
 assert.ok(limited.samples.some(s=>s.status==='skipped'));
 assert.equal(limited.samples.length,10,'every sample is accounted for');
 const ctl=new AbortController();ctl.abort();
 const c=planLabelMotion({frame:FRAME,samples,signal:ctl.signal});
 assert.equal(c.ok,false);assert.equal(c.reason,'cancelled');assert.equal(c.category,'failed');
 assert.equal(planLabelMotion({frame:FRAME,samples:[]}).reason,'invalid-input');
 assert.equal(planLabelMotion({frame:FRAME,samples:[sample(1,[]),sample(0,[])]}).reason,'invalid-input');
 assert.equal(planLabelMotion({frame:FRAME,samples,strategy:'nope'}).category,'invalid');
});

test('clearance: sampled evidence misses a fast crossing, the continuous test does not, and the note says which is which',()=>{
 const wall=R(-.1,-1,.2,2);
 const paths={L:[{time:0,rect:R(-6,-.25,1.6,.5)},{time:.2,rect:R(6,-.25,1.6,.5)}]};
 const r=checkClearance({paths,obstacles:[{id:'wall',rect:wall}],clearance:0});
 assert.equal(r.ok,false);assert.equal(r.proof,'collision');
 assert.equal(r.continuous.collisions.length,1);
 const c=r.continuous.collisions[0];assert.deepEqual([c.a,c.b],['L','wall']);
 // L is moving at 60 units per second: it overlaps the wall for (1.6+0.2)/60 s
 assert.ok(Math.abs((c.to-c.from)-(1.8/60))<1e-9,`interval ${c.to-c.from}`);
 assert.equal(r.continuous.assumes,'linear-between-keyframes');
 const rates=Object.fromEntries(r.sampled.map(s=>[s.fps,s]));
 assert.equal(rates[15].seen,false,'15 fps skips over it');
 assert.equal(rates[60].seen,true,'60 fps happens to land inside the 0.03 s overlap');
 assert.ok(r.sampled.every(s=>s.samples>0));
 assert.match(r.note,/evidence, not proof/);
 // an obstacle that is never touched
 const clear=checkClearance({paths,obstacles:[{id:'far',rect:R(-1,3,2,1)}],clearance:.5});
 assert.equal(clear.ok,true);assert.equal(clear.proof,'clear-if-linear');assert.equal(clear.continuous.clear,true);
 // required clearance larger than the miss distance is a collision
 assert.equal(checkClearance({paths,obstacles:[{id:'far',rect:R(-1,.5,2,1)}],clearance:.8}).continuous.clear,false);
});

test('clearance between two moving items, with keyframes the renderer interpolates between',()=>{
 const paths={A:[{time:0,rect:R(-5,0,1,1)},{time:1,rect:R(5,0,1,1)}],B:[{time:0,rect:R(5,0,1,1)},{time:1,rect:R(-5,0,1,1)}]};
 const r=checkClearance({paths,frameRates:[60]});
 assert.equal(r.continuous.collisions.length,1);assert.ok(r.continuous.collisions[0].from<.5&&r.continuous.collisions[0].to>.5);
 const lane=checkClearance({paths:{A:paths.A,B:[{time:0,rect:R(5,3,1,1)},{time:1,rect:R(-5,3,1,1)}]},frameRates:[60]});
 assert.equal(lane.ok,true);
 assert.equal(checkClearance({paths:{}}).reason,'invalid-input');
 assert.equal(checkClearance({paths:{A:[]}}).category,'invalid');
});

test('a plan feeds the clearance check: its keyframes are the paths, and the exact test covers the motion between them',()=>{
 const samples=Array.from({length:7},(_,i)=>sample(i/6,[{id:'L',rect:LBL,anchor:{x:-4+i,y:0}}]));
 const plan=planLabelMotion({frame:FRAME,samples,strategy:'sequence'});
 const paths=motionPaths(plan);
 assert.equal(paths.L.length,7);
 const wall={id:'wall',rect:R(-2.5,2,1,1)};
 assert.equal(checkClearance({paths,obstacles:[wall],clearance:.1}).ok,true);
 const hit=checkClearance({paths,obstacles:[{id:'wall',rect:R(-1,-.4,.4,.8)}],clearance:0});
 assert.equal(hit.continuous.clear,false);
});
