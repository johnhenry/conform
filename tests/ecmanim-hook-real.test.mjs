// A constrain binding inside ecmanim's real placement hook (recorded scene, captured by tooling/ecmanim-capture.mjs binding), then baked and replayed.
// ecmanim is never imported here. With ECMANIM_CHECKOUT the same assertions run on a fresh capture; without it that test skips with a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createBinding,bakePlacements,createBakedTrack,compareBake,unbake,restoreBinding,bakeBinding,checkPlacements} from '../extensions/ecmanim.mjs';
import {below} from '../model/recipes.mjs';

const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const read=()=>JSON.parse(readFileSync(new URL('./fixtures/ecmanim-binding.json',import.meta.url),'utf8'));
const rulesFor=ids=>({stack:(s,ctx)=>[below(s.ref(ids[1]),s.ref(ids[0]),{gap:ctx.params.gap,name:'stack:1'}),below(s.ref(ids[2]),s.ref(ids[1]),{gap:ctx.params.gap,name:'stack:2'})]});
const make=ids=>createBinding({rules:rulesFor(ids),parameters:{gap:t=>.2+.2*t}});

const check=data=>{
 const {ids,frames,problems,stats}=data,gapAt=t=>.2+.2*t;
 // the hook ran the binding once per frame, in order, and every frame is stacked with the animated gap
 assert.equal(frames.length,10);assert.equal(data.hookEvaluations,10);assert.equal(stats.evaluations,10);assert.deepEqual(data.hookResult,{ok:true,outcome:'applied'});
 for(const f of frames){
  const [a,b,c]=ids.map(id=>f.rects[id]);
  near(a.y-(b.y+b.height),gapAt(f.time),1e-6);near(b.y-(c.y+c.height),gapAt(f.time),1e-6);
  assert.equal(checkPlacements({frame:data.frame,items:ids.map(id=>({id,rect:f.rects[id]}))},f.rects).ok,true,`frame ${f.frame} has no overlaps`);
 }
 // the updater moved Beta sideways every frame while the rule held it vertically: different properties, no fight
 const xs=frames.map(f=>f.rects[ids[1]].x);
 for(let i=1;i<xs.length;i++)near(xs[i]-xs[i-1],.05,1e-6);
 // a seeked run equals the sequential one at the same time
 assert.deepEqual(Object.values(data.seek.rects),Object.values(data.seek.sequentialFrame));
 // the real problems the hook built, fed to a fresh binding, give exactly the placements the hook applied
 const fresh=make(ids);
 for(const p of problems){
  const out=fresh.solver(p),frame=frames[p.stamp.frameIndex];
  assert.equal(out.ok,true,out.message);
  for(const pl of out.placements)for(const k of ['x','y','width','height'])near(pl.rect[k],frame.rects[pl.id][k]);
  assert.equal(p.stamp.id,'placement');
 }
 // a repeated sample at the same time is one solve; ecmanim's stamp (time, frame index) is not part of the cache key
 const probe=make(ids);probe.solver(problems[0]);probe.solver({...problems[0],stamp:{...problems[0].stamp,frameIndex:99}});
 assert.equal(probe.stats.solves,1);assert.equal(probe.stats.skipped,1);
 // the cache key for ecmanim's partial-movie hash changes when a rule does
 const before=fresh.fingerprint;fresh.disable('stack');assert.notEqual(fresh.fingerprint,before);assert.match(before,/^constrain-binding:/);

 // bake what the hook placed, replay it without the binding, compare
 const times=frames.map(f=>f.time),procedural=t=>frames[times.findIndex(x=>Math.abs(x-t)<1e-9)].rects;
 const baked=bakePlacements({times,solveAt:procedural,source:{fingerprint:'hook-scene',camera:{zoom:1}},solver:{fingerprint:fresh.fingerprint},mode:'keyframes',tolerance:1e-6});
 assert.equal(baked.ok,true);
 const report=compareBake(baked.bake,procedural,{tolerance:1e-6,times});
 assert.equal(report.ok,true,JSON.stringify(report.violations[0]));
 assert.ok(baked.bake.tracks[ids[1]].times.length<times.length+1);
 const track=createBakedTrack(baked.bake);
 for(const f of frames)for(const id of ids)for(const k of ['x','y'])near(track.at(f.time).rects[id][k],f.rects[id][k]);
 // a baked track and a live binding hand control back and forth without double application
 const world=new Map(),writes=[];
 track.apply(.5,{write:(id,r)=>{world.set(id,r);writes.push(id);}});track.apply(.5,{write:()=>assert.fail('applied twice')});
 near(world.get(ids[0]).y,frames[4].rects[ids[0]].y);
 const live=make(ids);const viaBinding=bakeBinding(live,{times:[.1,.5],problemAt:t=>({...problems[0],stamp:{...problems[0].stamp,time:t}}),source:{fingerprint:'hook-scene'}});
 assert.equal(viaBinding.ok,true);
 assert.equal(restoreBinding(make(ids),viaBinding.bake).ok,true);assert.equal(unbake(baked.bake).reason,'inverse-impossible');
 // the binding's lifecycle against the real hook (attach, pause, resume, hold = freeze, unhold, detach, re-attach, Symbol.dispose)
 const L=data.lifecycle;
 assert.deepEqual(L.attach,{ok:true,state:'active'});near(L.attached.gap,.3,1e-6);assert.equal(L.again,'invalid-input','one attachment at a time');
 assert.equal(L.paused.state,'paused');assert.ok(L.paused.alphaMoved>.1,'a paused binding lets the animation move the label');assert.ok(L.paused.gap<.3-.1);
 assert.equal(L.resumed.state,'active');near(L.resumed.gap,.3,1e-6);
 assert.equal(L.held.state,'frozen');for(const m of L.held.moved)near(m,0,1e-9);
 assert.equal(L.unheld.state,'active');near(L.unheld.gap,.3,1e-6);
 assert.deepEqual(L.detached,{outcome:'applied',state:'detached'});assert.ok(L.free.alphaMoved>.05);assert.equal(L.second,'unchanged');
 assert.deepEqual(L.disposed,{disposed:true,hookState:'detached',retained:{rules:0,pins:0,observers:0,cache:0,problem:0,hook:0,parameters:0}});
 // a rendered comparison: the live binding and its bake (no solver, no hook) draw the same pixels and measure the same bounds in ecmanim's own renderer
 const rd=data.rendered;
 assert.ok(rd.frames>=10&&rd.inkPixels>0,'something was drawn');assert.equal(rd.differingPixels,0);assert.equal(rd.maxChannelDifference,0);assert.ok(rd.maxBoundsDeviation<1e-6);
};

test('a constrain binding in ecmanim\'s real placement hook, then baked and replayed (captured run)',()=>check(read()));

const live=process.env.ECMANIM_CHECKOUT?{}:{skip:'set ECMANIM_CHECKOUT to an ecmanim checkout to also capture the hook run live'};
test('live: the same checks against a fresh capture of the hook run',live,()=>{
 const dir=mkdtempSync(join(tmpdir(),'ecmanim-capture-'));
 try{
  const run=spawnSync(process.execPath,[new URL('../tooling/ecmanim-capture.mjs',import.meta.url).pathname,process.env.ECMANIM_CHECKOUT,'binding',dir],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  check(JSON.parse(readFileSync(join(dir,'ecmanim-binding.json'),'utf8')));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
