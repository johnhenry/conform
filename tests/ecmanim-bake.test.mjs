import test from 'node:test';
import assert from 'node:assert/strict';
import {bakePlacements,checkBake,migrateBake,createBakedTrack,mergeBakes,editBake,unbake,rebake,compareBake,createBakeStore,bakeBinding,restoreBinding,createBinding} from '../extensions/ecmanim.mjs';
import {equal} from '../model/index.mjs';

const R=(x,y,width,height)=>({x,y,width,height});
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const source={fingerprint:'scene-v1',fonts:['DejaVu Sans'],camera:{zoom:1,center:[0,0]}};
const solver={fingerprint:'labels:gap=.1',settings:{gap:.1}};
// a procedural placement: L glides right at 2 units per second, M sits still
const proc=t=>({L:R(-3+2*t,0,1,.5),M:R(1,2,1,.5)});
const times=[0,.25,.5,.75,1,1.25,1.5,1.75,2];
const bakeIt=extra=>bakePlacements({times,solveAt:proc,source,solver,authoring:{kind:'rules',rules:[{name:'glide',spec:{kind:'pin',id:'L'}}]},...extra});

test('a bake is versioned plain data with ids, explicit times, space, source, fonts, camera and solver settings',()=>{
 const r=bakeIt();assert.equal(r.ok,true);
 const b=r.bake;
 assert.equal(b.kind,'constrain.placement-bake');assert.equal(b.version,1);
 assert.deepEqual(b.ids,['L','M']);assert.deepEqual(b.tracks.L.times,times);assert.deepEqual(b.tracks.L.rects[2],[-2,0,1,.5]);
 assert.equal(b.space.name,'camera');assert.deepEqual(b.source.fonts,['DejaVu Sans']);assert.deepEqual(b.source.camera,{zoom:1,center:[0,0]});assert.deepEqual(b.solver.settings,{gap:.1});
 assert.deepEqual(JSON.parse(JSON.stringify(b)),b,'round-trips through JSON');
 assert.equal(checkBake(b).ok,true);assert.equal(migrateBake(b).ok,true);
 assert.equal(bakePlacements({times,solveAt:proc,solver}).reason,'invalid-input');
 assert.equal(bakePlacements({times:[1,0],solveAt:proc,source,solver}).reason,'invalid-input');
});

test('keyframe mode keeps only what linear interpolation needs, within tolerance, and replays the rest',()=>{
 const kf=bakeIt({mode:'keyframes',tolerance:1e-9}).bake;
 assert.deepEqual(kf.tracks.L.times,[0,2],'a straight glide needs two keyframes');assert.deepEqual(kf.tracks.M.times,[0,2]);
 const track=createBakedTrack(kf);
 for(const t of times)near(track.at(t).rects.L.x,proc(t).L.x);
 const curved=bakePlacements({times:Array.from({length:21},(_,i)=>i/10),solveAt:t=>({L:R(Math.sin(t*3),0,1,1)}),source,solver,mode:'keyframes',tolerance:.01}).bake;
 assert.ok(curved.tracks.L.times.length>2&&curved.tracks.L.times.length<21);
 const sampled=Array.from({length:21},(_,i)=>i/10);
 const report=compareBake(curved,t=>({L:R(Math.sin(t*3),0,1,1)}),{tolerance:.0101,times:sampled});
 assert.equal(report.ok,true,JSON.stringify(report.violations[0]));assert.ok(report.max<=.0101,'the tolerance holds at every source sample');
 const between=compareBake(curved,t=>({L:R(Math.sin(t*3),0,1,1)}),{tolerance:.0101});
 assert.ok(between.probes>report.probes,'the default check also probes between keyframes, where the guarantee does not reach');
});

test('replay: random access, reverse, pause, frame stepping and clamping, with no solver',()=>{
 const track=createBakedTrack(bakeIt().bake);
 const order=[1.9,0,.6,2,.3,.3,5,-1];
 const forward=order.map(t=>track.at(t));
 assert.deepEqual(order.map(t=>track.at(t)),forward,'pure');
 assert.deepEqual([...order].reverse().map(t=>track.at(t)),[...forward].reverse());
 near(track.at(.6).rects.L.x,-3+1.2);assert.equal(track.at(5).rects.L,undefined,'an object does not exist after its last sample');assert.deepEqual(track.at(5).absent,['L','M']);near(track.at(track.end).rects.L.x,1);
 assert.deepEqual(Object.keys(track.at(1,['M']).rects),['M']);
 assert.equal(track.frame(3).time,.75);near(track.position,.75);
 assert.equal(track.step(1).time,1);assert.equal(track.step(-2).time,.5);assert.equal(track.step(-99).time,0);
 track.seek(1);track.pause();const held=track.step(3);assert.equal(held.outcome,'unchanged');near(track.position,1);assert.equal(track.play(.5).outcome,'unchanged');
 track.resume();near(track.play(.5).time,1.5);near(track.play(-1).time,.5);near(track.play(-9).time,0);
 assert.equal(track.frame(99).reason,'unknown-target');assert.equal(track.at(NaN).reason,'invalid-input');
 const stepwise=createBakedTrack(bakePlacements({times:[0,1],solveAt:t=>({A:R(t,0,1,1)}),source,solver,interpolation:'step'}).bake);
 near(stepwise.at(.99).rects.A.x,0);near(stepwise.at(1).rects.A.x,1);
});

test('apply is absolute and idempotent: seeking back and forth or applying twice never doubles a move',()=>{
 const world=new Map(),writes=[];
 const track=createBakedTrack(bakeIt().bake);
 const io={write:(id,r)=>{world.set(id,r);writes.push(id);}};
 const first=track.apply(1,io);assert.deepEqual(first.applied,['L','M']);
 const again=track.apply(1,io);assert.equal(again.outcome,'unchanged');assert.equal(writes.length,2);
 track.apply(.5,io);track.apply(1,io);track.apply(1,io);
 near(world.get('L').x,-1);
 assert.deepEqual(world.get('M'),R(1,2,1,.5),'M never moved after the first write');assert.equal(writes.filter(x=>x==='M').length,1);
 const measured=new Map([['L',R(-1,0,1,.5)],['M',R(9,9,1,.5)]]),w2=[];
 track.forget();
 const r=track.apply(1,{measure:id=>measured.get(id),write:id=>w2.push(id)});
 assert.deepEqual(r.applied,['M'],'with a measure, only what is not already there is written');
});

test('inputs that change invalidate the bake explicitly; nothing stale is replayed',()=>{
 const bake=bakeIt().bake;
 const ok=createBakedTrack(bake,{inputs:{source:{fingerprint:'scene-v1',fonts:['DejaVu Sans'],camera:{center:[0,0],zoom:1}},solver:{fingerprint:'labels:gap=.1'},space:bake.space}});
 assert.equal(ok.at(1).ok,true);assert.equal(ok.stale,false);
 for(const [name,inputs] of [['source',{source:{fingerprint:'scene-v2'}}],['fonts',{source:{fonts:['Inter']}}],['camera',{source:{camera:{zoom:2,center:[0,0]}}}],['solver',{solver:{fingerprint:'other'}}],['solver-settings',{solver:{settings:{gap:.2}}}],['space',{space:{name:'world',units:'scene',origin:'center',yAxis:'up'}}]]){
  const t=createBakedTrack(bake,{inputs}),r=t.at(1);
  assert.equal(r.ok,false,name);assert.equal(r.reason,'stale-bake');assert.equal(r.category,'missing');assert.deepEqual(r.detail.changed,[name]);
  assert.equal(t.frame(0).reason,'stale-bake');assert.equal(t.apply(1,{write(){assert.fail('no write when stale');}}).reason,'stale-bake');
 }
 const t=createBakedTrack(bake);t.invalidate('a font was swapped');assert.equal(t.at(0).reason,'stale-bake');assert.equal(t.validate().reason,'stale-bake');
 t.revalidate();assert.equal(t.at(0).ok,true);
});

test('authoring is kept apart: unbake restores it, edits are reported as lost, and without authoring there is no inverse',()=>{
 const authoring={kind:'rules',rules:[{name:'glide',spec:{kind:'pin',id:'L'}}]};
 const b=bakeIt().bake;
 const back=unbake(b);assert.equal(back.ok,true);assert.deepEqual(back.authoring,authoring);assert.deepEqual(back.discarded,[]);
 // rebake from the restored authoring gives the same bake
 assert.deepEqual(bakePlacements({times,solveAt:proc,source,solver,authoring:back.authoring}).bake,b,'bake and unbake round-trip');
 const edited=editBake(b,{id:'L',time:.5,rect:R(0,0,1,.5)});
 assert.equal(edited.ok,true);near(createBakedTrack(edited.bake).at(.5).rects.L.x,0);near(createBakedTrack(b).at(.5).rects.L.x,-2,1e-9);
 assert.equal(unbake(edited.bake).discarded.length,1);
 const inserted=editBake(b,{id:'L',time:.6,rect:R(7,7,1,1)});assert.deepEqual(inserted.bake.tracks.L.times.slice(0,4),[0,.25,.5,.6]);
 assert.equal(editBake(b,{id:'Nope',time:0,rect:R(0,0,1,1)}).reason,'unknown-target');
 const bare=bakeIt({authoring:undefined}).bake;
 const none=unbake(bare);assert.equal(none.ok,false);assert.equal(none.reason,'inverse-impossible');assert.equal(none.category,'conflict');assert.match(none.message,/cannot be recovered from samples/);
});

test('validation: malformed, unknown kind, unsupported and future versions; hostile data never throws',()=>{
 const b=bakeIt().bake;
 assert.equal(checkBake(null).reason,'malformed');
 assert.equal(checkBake({...b,kind:'x'}).reason,'unknown-kind');
 assert.equal(checkBake({...b,version:0}).reason,'unsupported-version');
 const future=checkBake({...b,version:2});assert.equal(future.reason,'future-version');assert.equal(future.category,'invalid');
 const broken=structuredClone(b);broken.tracks.L.times[1]=broken.tracks.L.times[0];
 const m=checkBake(broken);assert.equal(m.reason,'malformed');assert.equal(m.detail.path,'bake.tracks.L.times[1]');
 const bad2=structuredClone(b);bad2.tracks.M.rects[0]=[1,2,3];assert.equal(checkBake(bad2).detail.path,'bake.tracks.M.rects[0]');
 assert.equal(checkBake(new Proxy({},{get(){throw new Error('trap');}})).ok,false);
 assert.throws(()=>createBakedTrack({}),e=>e.reason==='unknown-kind'||e.reason==='malformed');
});

test('merging: parallel segments for different objects, sequential ones for the same, and conflicts refused',()=>{
 const a=bakePlacements({times:[0,1],solveAt:t=>({A:R(t,0,1,1)}),source:{fingerprint:'s'},solver,authoring:{a:1}}).bake;
 const c=bakePlacements({times:[0,1],solveAt:t=>({B:R(0,t,1,1)}),source:{fingerprint:'s'},solver}).bake;
 const both=mergeBakes([a,c]);assert.equal(both.ok,true);
 const track=createBakedTrack(both.bake);near(track.at(.5).rects.A.x,.5);near(track.at(.5).rects.B.y,.5);assert.deepEqual(track.ids,['A','B']);
 const later=bakePlacements({times:[2,3],solveAt:t=>({A:R(t,0,1,1)}),source:{fingerprint:'s'},solver}).bake;
 const seq=createBakedTrack(mergeBakes([a,later]).bake);near(seq.at(2.5).rects.A.x,2.5);assert.deepEqual(seq.bake.tracks.A.times,[0,1,2,3]);
 const clash=mergeBakes([a,a]);assert.equal(clash.reason,'duplicate-id');
 const world=bakePlacements({times:[0],solveAt:()=>({Z:R(0,0,1,1)}),source:{fingerprint:'s'},solver,space:{name:'world',units:'scene',origin:'center',yAxis:'up'}}).bake;
 assert.equal(mergeBakes([a,world]).reason,'space-mismatch');
 assert.equal(unbake(both.bake).reason,'inverse-impossible','a merge cannot say which authoring was which');
});

test('failed and cancelled bakes keep the last good bake; the store never replaces it with a partial one',()=>{
 const store=createBakeStore();
 assert.equal(store.bake({times,solveAt:proc,source,solver}).ok,true);
 const good=store.current;
 const failing=store.bake({times,solveAt:t=>t>1?{ok:false,reason:'infeasible',category:'conflict',message:'no room'}:proc(t),source,solver});
 assert.equal(failing.ok,false);assert.equal(failing.reason,'bake-failed');assert.equal(failing.detail.time,1.25);assert.equal(failing.detail.done,5);
 assert.equal(failing.retained,good);assert.equal(store.current,good);
 const threw=store.bake({times,solveAt:t=>{if(t>.4)throw new Error('boom');return proc(t);},source,solver});
 assert.equal(threw.reason,'bake-failed');assert.equal(store.current,good);
 const ctl=new AbortController();ctl.abort();
 const cancelled=store.bake({times,solveAt:proc,source,solver,signal:ctl.signal});
 assert.equal(cancelled.reason,'cancelled');assert.equal(cancelled.retained,good);assert.equal(store.current,good);
 const next=store.rebake({source:{...source,fingerprint:'scene-v2'},solveAt:proc});
 assert.equal(next.ok,true);assert.equal(store.current.source.fingerprint,'scene-v2');assert.deepEqual(store.current.request.times,times);
 assert.equal(createBakeStore().rebake({}).reason,'no-bake');
 assert.equal(rebake(good,{solveAt:t=>{throw new Error('x');}}).retained,good);
});

test('baked against procedural: keyframes and intermediate samples within a tolerance, and rendered-style checks through a custom reader',()=>{
 const b=bakeIt({mode:'keyframes'}).bake;
 const ok=compareBake(b,proc,{tolerance:1e-9});assert.equal(ok.ok,true);assert.ok(ok.probes>=3);assert.equal(ok.intermediate,0);
 const wrong=compareBake(b,t=>({L:R(-3+2*t,.01,1,.5),M:R(1,2,1,.5)}),{tolerance:1e-3});
 assert.equal(wrong.ok,false);assert.equal(wrong.violations[0].id,'L');assert.ok(wrong.perId.L>=.01-1e-12);
 // a "rendered" comparison: both sides are measurements, for example projected pixel rectangles
 const px=r=>({...r,x:Math.round(r.x*100)/100});
 const rendered=compareBake(b,t=>Object.fromEntries(Object.entries(proc(t)).map(([k,r])=>[k,px(r)])),{tolerance:.006,baked:t=>Object.fromEntries(Object.entries(createBakedTrack(b).at(t).rects).map(([k,r])=>[k,px(r)]))});
 assert.equal(rendered.ok,true);
 const curved=bakePlacements({times:[0,1,2],solveAt:t=>({L:R(t*t,0,1,1)}),source,solver,mode:'keyframes',tolerance:1}).bake;
 const mid=compareBake(curved,t=>({L:R(t*t,0,1,1)}),{tolerance:1e-6});
 assert.equal(mid.ok,false);assert.ok(mid.intermediate>0,'a lossy bake is wrong between keyframes, and the check sees it');
 assert.equal(compareBake(b,()=>({ok:false,reason:'x'}),{}).reason,'bake-failed');
});

test('bake a binding, replay without it, then restore the live binding from the bake',()=>{
 const make=()=>createBinding({rules:{follow:(s,ctx)=>equal(s.ref('Label').left,s.fixed('Anchor').right+ctx.params.gap,{name:'follow'})},parameters:{gap:t=>.2+t}});
 const problemAt=t=>({frame:R(-7,-4,14,8),items:[{id:'Anchor',rect:R(-1,-1,2,1),movable:false},{id:'Label',rect:R(-5,-1,2,1)}]});
 const binding=make();
 binding.disable('follow');binding.enable('follow');binding.pin('Label',{y:-1});
 const baked=bakeBinding(binding,{times:[0,.5,1,1.5],problemAt,source});
 assert.equal(baked.ok,true,baked.message);
 near(createBakedTrack(baked.bake).at(1).rects.Label.x,1+1.2,1e-6);
 assert.equal(baked.bake.authoring.kind,'binding');
 // a fresh binding with the same builders gets its state back from the bake alone
 const fresh=make();
 binding.dispose();
 const restored=restoreBinding(fresh,baked.bake);
 assert.equal(restored.ok,true);assert.deepEqual(fresh.snapshot().pins,{Label:{y:-1}});assert.equal(fresh.paused,false);assert.equal(fresh.held,false);
 const again=bakeBinding(fresh,{times:[0,.5,1,1.5],problemAt,source});
 assert.deepEqual(again.bake.tracks,baked.bake.tracks,'the restored binding reproduces the baked placements');
 assert.equal(restoreBinding(fresh,bakeIt({authoring:undefined}).bake).reason,'inverse-impossible');
 assert.equal(restoreBinding(fresh,bakeIt().bake).reason,'inverse-impossible','authoring that is not a binding snapshot is not guessed at');
 assert.equal(bakeBinding({},{}).reason,'invalid-input');
});
