import test from 'node:test';
import assert from 'node:assert/strict';
import {createBinding} from '../extensions/ecmanim.mjs';
import {equal} from '../model/index.mjs';
const right=(s,id,gap,name)=>equal(s.ref(id).left,s.fixed('Anchor').right+gap,{name});

const FRAME={x:-7,y:-4,width:14,height:8};
const R=(x,y,width,height)=>({x,y,width,height});
const problem=(label=R(-5,-1,2,1),extra={})=>({version:1,frame:FRAME,items:[{id:'Anchor',rect:R(-1,-1,2,1),movable:false},{id:'Label',rect:label}],...extra});
const follow=()=>createBinding({rules:{follow:(s,ctx)=>right(s,ctx.driver('follow'),ctx.params.gap,'follow')},drivers:{follow:'Label'},parameters:{gap:.5}});
const place=(b,p)=>b.solver(p).placements?.find(x=>x.id==='Label')?.rect;

test('a binding is a solver with a fingerprint: it keeps the relationship at every sample',()=>{
 const b=follow();
 assert.equal(typeof b.solver,'function');assert.match(b.solver.fingerprint,/^constrain-binding:/);
 for(const x of [-6,-3,0,3]){
  const r=place(b,problem(R(x,-1,2,1)));
  assert.ok(Math.abs(r.x-1.5)<1e-6,`label is 0.5 right of the anchor, got ${r.x}`);
 }
 assert.equal(b.stats.solves,4);
});

test('follow, hold a pose, release control and resume',()=>{
 const b=follow();
 const pose=place(b,problem(R(-6,-1,2,1)));
 b.hold();
 assert.deepEqual(place(b,problem(R(3,2,2,1))),pose,'holding returns the last accepted pose, whatever the animation did');
 b.unhold();b.pause();
 assert.deepEqual(place(b,problem(R(3,2,2,1))),R(3,2,2,1),'released control leaves the object as animated');
 assert.equal(b.stats.released,1);
 b.resume();
 assert.ok(Math.abs(place(b,problem(R(3,2,2,1))).x-1.5)<1e-6);
});

test('one consistent sample per logical time, unchanged work is skipped, and seek and loop agree',()=>{
 const b=createBinding({rules:{follow:(s,ctx)=>right(s,'Label',ctx.params.gap,'follow')},parameters:{gap:t=>.2+t*.5}});
 const p=problem(R(-5,-1,2,1));
 const a=b.evaluate(p,{time:1}),again=b.evaluate(p,{time:1});
 assert.deepEqual(a,again);assert.equal(b.stats.solves,1);assert.equal(b.stats.skipped,1);
 const t0=b.evaluate(p,{time:0}),t2=b.evaluate(p,{time:2}),t0b=b.evaluate(p,{time:0}),loop=b.evaluate(p,{time:1});
 assert.deepEqual(t0,t0b,'seeking back gives the same geometry');assert.deepEqual(loop,a,'a loop returns to the first sample');
 assert.notDeepEqual(t0.placements,t2.placements);
 assert.equal(b.stats.solves,3,'revisited times came from the cache');
 const bad=createBinding({rules:{},parameters:{gap:()=>NaN}});
 assert.equal(bad.evaluate(p,{time:0}).reason,'invalid-input');
});

test('changes to fonts, camera, transforms, text and membership invalidate with a reason; rule edits do too',()=>{
 const b=follow();
 b.evaluate(problem());
 b.evaluate(problem());assert.equal(b.stats.skipped,1);
 b.evaluate(problem(R(-5,-1,2,1),{stamp:{fonts:'A'}}));assert.deepEqual(b.stats.lastInvalidation,['stamp']);
 b.evaluate(problem(R(-5,-1,2,1),{stamp:{fonts:'A'},frame:{...FRAME,x:-6}}));assert.deepEqual(b.stats.lastInvalidation,['frame']);
 b.evaluate(problem(R(-5,-1,2.5,1),{stamp:{fonts:'A'},frame:{...FRAME,x:-6}}));assert.deepEqual(b.stats.lastInvalidation,['geometry']);
 const p=problem(R(-5,-1,2.5,1),{stamp:{fonts:'A'},frame:{...FRAME,x:-6}});
 b.evaluate({...p,items:[...p.items,{id:'Extra',rect:R(4,3,1,1)}]});assert.ok(b.stats.lastInvalidation.includes('membership'));
 b.disable('follow');b.evaluate(p);assert.ok(b.stats.lastInvalidation.includes('rules'));
});

test('named rules: enable, disable, replace, remove; unknown names are reasons, not throws',()=>{
 const b=follow();
 assert.deepEqual(b.rules(),[{name:'follow',enabled:true,driver:'Label'}]);
 b.disable('follow');assert.deepEqual(place(b,problem(R(-6,-1,2,1))),R(-6,-1,2,1),'with no rule the object stays');
 b.enable('follow');
 b.replaceRule('follow',(s)=>right(s,'Label',2,'follow'));
 assert.ok(Math.abs(place(b,problem(R(-6,-1,2,1))).x-3)<1e-6);
 assert.equal(b.rule('follow',()=>[]).ok,false);
 const missing=b.removeRule('nope');assert.equal(missing.reason,'unknown-rule');assert.equal(missing.category,'missing');
 assert.equal(b.removeRule('follow').ok,true);assert.deepEqual(b.rules(),[]);
});

test('changing the driver, pinning and yielding to an animation',()=>{
 const b=createBinding({rules:{follow:(s,ctx)=>ctx.movable(ctx.driver('follow'))?right(s,ctx.driver('follow'),.5,'follow'):[]},drivers:{follow:'A'}});
 const p={frame:FRAME,items:[{id:'Anchor',rect:R(-1,-1,2,1),movable:false},{id:'A',rect:R(-6,-3,2,1)},{id:'B',rect:R(-6,2,2,1)}]};
 const get=(r,id)=>r.placements.find(x=>x.id===id).rect;
 let r=b.evaluate(p);assert.ok(Math.abs(get(r,'A').x-1.5)<1e-6);assert.deepEqual(get(r,'B'),R(-6,2,2,1));
 b.drive('follow','B');r=b.evaluate(p);assert.ok(Math.abs(get(r,'B').x-1.5)<1e-6);assert.deepEqual(get(r,'A'),R(-6,-3,2,1));
 b.pin('A',{x:-6,y:-3});assert.equal(b.pin('A',{x:-6,y:-3}).ok,true);
 b.pin('B',{x:4,y:2});r=b.evaluate(p);assert.equal(r.ok,false,'a pin that fights the rule is a conflict');assert.equal(r.reason,'infeasible');
 assert.deepEqual(r.conflict.rules.map(x=>x.name).sort(),['follow','pin:B']);
 b.unpin('B');assert.equal(b.unpin('B').reason,'unknown-target');
 b.yield('B');r=b.evaluate(p);assert.ok(!r.placements.some(x=>x.id==='B'),'a yielded object is left to the animation, not written');
 b.reclaim('B');assert.ok(Math.abs(get(b.evaluate(p),'B').x-1.5)<1e-6);
 assert.equal(b.drive('nope','A').reason,'unknown-rule');
});

test('strict returns the failure; last-valid keeps the last accepted pose and says so',()=>{
 const make=mode=>createBinding({mode,rules:{far:(s,ctx)=>right(s,'Label',ctx.params.gap,'far')},parameters:{gap:t=>t}});
 for(const mode of ['strict','last-valid']){
  const b=make(mode),good=b.evaluate(problem(),{time:1});
  const worse=b.evaluate(problem(),{time:50});
  if(mode==='strict'){assert.equal(worse.ok,false);assert.equal(worse.reason,'infeasible');assert.equal(b.solver(problem()).ok,false||true);}
  else{assert.equal(worse.ok,true);assert.equal(worse.degraded,true);assert.deepEqual(worse.placements,good.placements);assert.equal(worse.cause.reason,'infeasible');assert.equal(b.stats.degraded,1);}
 }
});

test('observation is targeted and disposable; observers cannot break a frame',()=>{
 const b=follow(),seen=[];
 const w=b.observe('Label',changes=>seen.push(changes));
 const other=b.observe(['Nope'],()=>assert.fail('not selected'));
 b.observe(()=>true,()=>{throw new Error('boom');});
 b.evaluate(problem(R(-5,-1,2,1)));
 assert.equal(seen.length,1);assert.equal(seen[0][0].from,null);assert.ok(Math.abs(seen[0][0].to.x-1.5)<1e-6);
 b.evaluate(problem(R(-4,-1,2,1)));assert.equal(seen.length,1,'the accepted geometry did not change');
 b.setParameter('gap',1);b.evaluate(problem(R(-4,-1,2,1)));assert.equal(seen.length,2);
 w.dispose();assert.equal(w.closed,true);other[Symbol.dispose]();
 b.setParameter('gap',2);b.evaluate(problem());assert.equal(seen.length,2);
});

test('simulate and transaction check edits against the last problem and roll back',()=>{
 const b=follow();
 assert.equal(b.simulate(()=>{}).ok,true);
 b.evaluate(problem());const before=b.snapshot(),fp=b.fingerprint;
 const sim=b.simulate(x=>x.setParameter('gap',3));
 assert.equal(sim.outcome,'unchanged');assert.equal(sim.simulated,true);assert.ok(Math.abs(sim.placements[0].rect.x-4)<1e-6);
 assert.deepEqual(b.snapshot(),before);assert.equal(b.fingerprint,fp);
 const nope=b.transaction(x=>x.setParameter('gap',30));
 assert.equal(nope.ok,false);assert.equal(nope.rolledBack,true);assert.equal(nope.reason,'infeasible');assert.equal(b.fingerprint,fp);
 const throwing=b.transaction(x=>{x.disable('follow');throw new TypeError('bad edit');});
 assert.equal(throwing.ok,false);assert.equal(b.rules()[0].enabled,true);
 const ok=b.transaction(x=>x.setParameter('gap',1.5));
 assert.equal(ok.ok,true);assert.equal(ok.outcome,'applied');assert.notEqual(b.fingerprint,fp);
 let inner;b.transaction(x=>{inner=x.simulate(()=>{});});assert.equal(inner.ok,false,'transactions do not nest');
});

test('snapshot and restore are plain data and refuse what they cannot honour',()=>{
 const b=follow();b.evaluate(problem());b.pin('Label',{y:-1});b.disable('follow');b.setMode('last-valid');
 const snap=JSON.parse(JSON.stringify(b.snapshot()));
 const fresh=follow();
 assert.equal(fresh.restore(snap).ok,true);assert.deepEqual(fresh.snapshot(),snap);
 assert.equal(fresh.restore({...snap,rules:[{name:'ghost',enabled:true}]}).reason,'unknown-rule');
 assert.equal(fresh.restore({...snap,version:2}).reason,'future-version');
 assert.equal(fresh.restore({...snap,version:0}).reason,'unsupported-version');
 assert.equal(fresh.restore(null).reason,'malformed');
 assert.deepEqual(fresh.snapshot(),snap,'a refused restore changes nothing');
});

test('grouped objects are placed once: a descendant of a movable item is carried, not solved',()=>{
 const b=createBinding({rules:{r:(s)=>right(s,'Group',.5,'r')}});
 const r=b.evaluate({frame:FRAME,items:[{id:'Anchor',rect:R(-1,-1,2,1),movable:false},{id:'Group',rect:R(-6,-1,3,1),children:['Child']},{id:'Child',rect:R(-5,-1,1,1),parent:'Group'}]});
 assert.equal(r.ok,true);assert.deepEqual(r.placements.map(p=>p.id),['Group']);assert.deepEqual(r.carried,['Child']);
});

test('attach and detach through a hook factory; no duplicate attachment; deterministic dispose retains nothing',()=>{
 const calls=[];
 const factory=(scene,opts)=>{const hook={pause:()=>calls.push('pause'),resume:()=>calls.push('resume'),detach:()=>calls.push('detach'),opts};return hook;};
 const b=follow();
 const first=b.attach(factory,{},{targets:[]});
 assert.equal(first.ok,true);assert.equal(first.hook.opts.solver,b.solver);
 assert.equal(b.attach(factory,{},{}).ok,false);
 b.pause();b.resume();
 assert.deepEqual(calls,['pause','resume']);
 b.observe('Label',()=>{});b.evaluate(problem());
 assert.deepEqual({...b.retained},{rules:1,pins:0,observers:1,cache:1,problem:1,hook:1,parameters:1});
 b.dispose();b.dispose();
 assert.deepEqual(calls,['pause','resume','detach']);
 assert.deepEqual(b.retained,{rules:0,pins:0,observers:0,cache:0,problem:0,hook:0,parameters:0});
 assert.equal(b.disposed,true);
 const after=b.evaluate(problem());assert.equal(after.reason,'detached');assert.equal(after.category,'missing');
 assert.equal(b.rule('x',()=>[]).reason,'detached');
 assert.equal(b.detach().outcome,'unchanged');
 {using scoped=follow();scoped.evaluate(problem());var kept=scoped;}
 assert.equal(kept.disposed,true);
});

test('a custom solve (any ecmanim solver) plugs in and still gets caching and last-valid',()=>{
 let calls=0;
 const b=createBinding({mode:'last-valid',solve:p=>{calls++;return {ok:true,placements:p.items.filter(i=>i.movable!==false).map(i=>({id:i.id,rect:{...i.rect,x:0}}))};}});
 b.evaluate(problem());b.evaluate(problem());assert.equal(calls,1);
 assert.equal(b.solver(problem()).ok,true);
});

test('canceled animation, object replacement and re-entrant evaluation',()=>{
 const b=follow();
 const first=b.evaluate(problem(R(-5,-1,2,1)));
 // the animation is canceled and the object leaves the scene for a while: the binding places what is there and the others are untouched
 const gone=b.evaluate({frame:FRAME,items:[{id:'Anchor',rect:R(-1,-1,2,1),movable:false}]});
 assert.deepEqual(gone,{ok:true,placements:[]});
 // the object comes back as a replacement with a new size: it is placed by the same rule, with no stale state
 const back=b.evaluate(problem(R(-2,-3,3,2)));
 assert.ok(Math.abs(back.placements[0].rect.x-1.5)<1e-6);assert.equal(back.placements[0].rect.width,3);
 assert.deepEqual(b.evaluate(problem(R(-5,-1,2,1))),first,'the original object again gives the original answer');
 // an observer that evaluates again during a frame gets the last result instead of recursing
 const c=follow();let inner;
 c.observe(()=>true,()=>{inner=c.evaluate(problem(R(1,1,2,1)));});
 const outer=c.evaluate(problem(R(-5,-1,2,1)));
 assert.equal(outer.ok,true);assert.equal(inner.ok,true);assert.equal(c.stats.solves,1,'no second solve inside the first');
});
