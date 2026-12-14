// Capture real ecmanim output as fixtures for the ecmanim entry. Constrain never imports ecmanim in its package code;
// this script is the one place that does, by path, and it only runs when you point it at a checkout.
//
//   node tooling/ecmanim-capture.mjs <ecmanim-checkout> measure [out-dir]  # real measureBounds / measureText / measureAnchors  -> tests/fixtures/ecmanim-measured.json
//   node tooling/ecmanim-capture.mjs <ecmanim-checkout> slot [out-dir]     # ecmanim's comparison example with constrain plugged in -> tests/fixtures/ecmanim-slot.json
//   node tooling/ecmanim-capture.mjs <ecmanim-checkout> motion [out-dir]   # constrain's planned label motion replayed in ecmanim and judged by its own inspectMotion -> tests/fixtures/ecmanim-motion.json
//   node tooling/ecmanim-capture.mjs <ecmanim-checkout> binding [out-dir]  # a constrain binding in ecmanim's placement hook over a recorded scene -> tests/fixtures/ecmanim-binding.json
//
// `measure` needs a checkout with the measurement API (main). `slot` needs one that has `examples/measure-compare` and
// `adaptTopLeftSolver` (ecmanim PR #213, until it merges). Node 26 runs ecmanim's TypeScript directly. Needs `npm ci` in the checkout.
// The tests read the captured files; `tests/ecmanim-real.test.mjs` can also run against a live checkout when ECMANIM_CHECKOUT is set.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createLabelPlacer,createTopLeftSolver,createBinding,planLabelMotion,bakePlacements,createBakedTrack} from '../extensions/ecmanim.mjs';
import {below} from '../model/recipes.mjs';

const [,, checkoutArg,mode='measure',outDir]=process.argv;
if(!checkoutArg||!['measure','slot','binding','motion'].includes(mode)){console.error('usage: node tooling/ecmanim-capture.mjs <ecmanim-checkout> [measure|slot|binding|motion] [out-dir]');process.exit(2);}
const root=resolve(checkoutArg);
const load=rel=>import(pathToFileURL(join(root,rel)).href);
const git=(...a)=>execFileSync('git',['-C',root,...a],{encoding:'utf8'}).trim();
const source={commit:git('rev-parse','HEAD'),ref:process.env.ECMANIM_REF??git('rev-parse','--abbrev-ref','HEAD'),note:'Numbers rounded to 9 decimals.'};
const round=v=>typeof v==='number'?Math.round(v*1e9)/1e9:Array.isArray(v)?v.map(round):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,round(x)])):v;
const out=name=>outDir?pathToFileURL(join(resolve(outDir),name)):new URL(`../tests/fixtures/${name}`,import.meta.url);
const write=(name,data)=>{writeFileSync(out(name),JSON.stringify(round(data),null,1)+'\n');console.log('wrote',out(name).pathname);};

const {Text,Line,Camera,Mobject,loadVectorFont}=await load('src/node.ts');
const M=await load('src/measure/index.ts');
await loadVectorFont();

if(mode==='measure'){
 const ends=[{x:3,y:.62},{x:3,y:.5},{x:3,y:.41}];
 const make=()=>['Revenue','Costs','Margin'].map((s,i)=>{const t=new Text(s,{fontSize:.4});t.moveTo([ends[i].x+.15+t.getWidth()/2,ends[i].y,0]);t.name=s;return t;});
 const labels=make(),ids=labels.map(l=>M.mobjectId(l));
 const camera=new Camera();
 const line=new Line([-3,-1,0],[3,.62,0]);
 const record=l=>({id:M.mobjectId(l),bounds:M.measureBounds(l,{camera}),text:M.measureText(l)});
 const before=labels.map(record);
 // plan with constrain, apply by shifting the real mobjects, re-measure
 const placer=createLabelPlacer({frame:{x:-7.111111,y:-4,width:14.222222,height:8},gap:.12,offset:.15,
  labels:before.map((b,i)=>({id:b.id,rect:b.bounds.collision.rect,anchor:ends[i]}))});
 const planned=placer.place();
 if(!planned.ok)throw new Error('plan failed: '+planned.reason);
 for(const [i,l] of labels.entries()){const p=planned.placements[i];l.shift([p.delta.dx,p.delta.dy,0]);}
 const after=labels.map(record);
 // planPlacement's own problem, for a default and a panned camera, as the solver slot receives it
 const problems={};
 for(const [name,frameCenter] of [['default',[0,0,0]],['panned',[2,1,0]]]){
  const ls=make(),cam=new Camera();cam.frameCenter=frameCenter;let seen;
  const solver=p=>{seen=JSON.parse(JSON.stringify(p));return {ok:true,placements:p.items.map(i=>({id:i.id,rect:i.rect}))};};
  solver.fingerprint='capture';
  M.planPlacement(ls,{solver,camera:cam});
  problems[name]={frameCenter,problem:seen};
 }
 write('ecmanim-measured.json',{source,frame:{x:-7.111111,y:-4,width:14.222222,height:8},anchorsWorld:ends,ids,
  labels:{before,after},plan:{rects:planned.rects,placements:planned.placements.map(p=>({id:p.id,rect:p.rect,delta:p.delta}))},
  pixelsPerUnit:1920/14.222222,
  line:{id:M.mobjectId(line),bounds:M.measureBounds(line,{camera}),anchors:M.measureAnchors(line,{samples:3})},
  empty:{id:M.mobjectId(new Mobject()),anchors:M.measureAnchors(new Mobject())},
  textAnchors:M.measureAnchors(labels[0]),problems});
}else if(mode==='motion'){
 const {Scene}=await load('src/scene/Scene.ts');
 const fps=30,frames=30,frame={x:-7.111111,y:-4,width:14.222222,height:8};
 const probe=new Text('Flipper',{fontSize:.5}),size=M.measureBounds(probe,{camera:new Camera()}).collision.rect;
 const label={width:size.width,height:size.height};
 // an anchor in the middle and a wall that blocks the right side on even frames and the left side on odd frames: every still is valid, a frame-by-frame choice flips sides
 const samples=Array.from({length:frames},(_,i)=>({time:i/fps,labels:[{id:'Flipper',rect:{x:0,y:0,...label},anchor:{x:0,y:-.5}}],
  obstacles:[i%2===0?{id:'wall',rect:{x:.15,y:-1.3,width:3.2,height:1.6}}:{id:'wall',rect:{x:-3.35,y:-1.3,width:3.2,height:1.6}}]}));
 const strategies={naive:{strategy:'frame-local',weights:{sideSwitch:0,smooth:0}},planned:{strategy:'lookahead',window:6}};
 const result={source,fps,frames,strategies:{}};
 for(const [name,opts] of Object.entries(strategies)){
  const plan=planLabelMotion({frame,samples,gap:.1,...opts});
  if(!plan.ok)throw new Error(`${name}: ${plan.message}`);
  const baked=bakePlacements({times:plan.samples.map(s=>s.time),solveAt:t=>({Flipper:plan.samples.find(s=>Math.abs(s.time-t)<1e-9).placements[0].rect}),source:{fingerprint:'motion'},solver:{fingerprint:name}});
  const track=createBakedTrack(baked.bake);
  const anchor=new Text('Anchor',{fontSize:.5}).shift([0,-.5,0]);
  const flipper=new Text('Flipper',{fontSize:.5});
  const factory=async()=>{
   const s=new Scene({fps});
   s.construct=async function(){
    this.add(anchor,flipper);
    let n=0;
    flipper.addUpdater(m=>{const r=track.at(Math.min(n,frames-1)/fps).rects.Flipper;n++;m.moveTo([r.x+r.width/2,r.y+r.height/2,0]);});
    await this.wait((frames-1)/fps);
   };
   return s;
  };
  const report=await M.inspectMotion(null,{sceneFactory:factory,exempt:[{checks:['text-overlap','cut','small-text','off-screen'],reason:'not under test'}]});
  result.strategies[name]={sideSwitches:plan.metrics.sideSwitches,displacement:plan.metrics.displacement,objective:plan.metrics.objective,
   problems:report.problems.map(p=>({check:p.check,occurrences:p.occurrences,samples:p.samples})),proof:report.proof,note:report.note};
 }
 write('ecmanim-motion.json',result);
}else if(mode==='binding'){
 const {Scene}=await load('src/scene/Scene.ts');
 const seek=await load('src/scene/seek.ts');
 const camera=new Camera();
 const build=()=>{
  const ms=['Alpha','Beta','Gamma'].map((s,i)=>{const t=new Text(s,{fontSize:.5});t.shift([[0,.1,.2][i],[0,.1,-.1][i],0]);return t;});
  const ids=ms.map(m=>M.mobjectId(m));
  const binding=createBinding({rules:{stack:(sc,ctx)=>[below(sc.ref(ids[1]),sc.ref(ids[0]),{gap:ctx.params.gap,name:'stack:1'}),below(sc.ref(ids[2]),sc.ref(ids[1]),{gap:ctx.params.gap,name:'stack:2'})]},parameters:{gap:t=>.2+.2*t}});
  const problems=[],opts=binding.hookOptions();
  const solver=p=>{problems.push(JSON.parse(JSON.stringify(p)));return opts.solver(p);};
  Object.defineProperty(solver,'fingerprint',{get:()=>opts.solver.fingerprint});
  let hook;
  const factory=async()=>{
   const s=new Scene({fps:10});
   s.construct=async function(){
    this.add(...ms);
    ms[1].addUpdater((m,dt)=>m.shift([0.5*dt,0,0]));
    hook=M.attachPlacementHook(this,{targets:ms,solver,onResult:opts.onResult});
    await this.wait(1);
   };
   return s;
  };
  return {ms,ids,binding,problems,factory,hook:()=>hook};
 };
 // snapshots hold copies of the scene's mobjects in order, so they are matched to the ids by position
 const rectsOf=(mobjects,ids)=>Object.fromEntries(ids.map((id,i)=>[id,M.measureBounds(mobjects[i],{camera}).collision.rect]));
 const run=build();
 const rec=await seek.recordScene(null,{sceneFactory:run.factory});
 const frames=[];
 for(let f=0;f<rec.frameCount;f++)frames.push({frame:f,time:rec.frameTimes[f],rects:rectsOf(rec.snapshot(f).mobjects,run.ids)});
 const again=build(),seeked=await seek.snapshotSceneAt(null,.4,{sceneFactory:again.factory});
 const at4=rectsOf(seeked.mobjects,run.ids);
 write('ecmanim-binding.json',{source,frame:{x:-7.111111,y:-4,width:14.222222,height:8},ids:run.ids,frames,
  seek:{time:.4,rects:at4,sequentialFrame:frames.find(f=>Math.abs(f.time-.4)<1e-6)?.rects??null},
  problems:[run.problems[0],run.problems[Math.floor(run.problems.length/2)],run.problems.at(-1)],
  stats:run.binding.stats,hookEvaluations:run.hook().evaluations,hookResult:{ok:run.hook().lastResult?.ok,outcome:run.hook().lastResult?.outcome},fingerprint:run.binding.fingerprint});
}else{
 const run=await load('examples/measure-compare/run.ts');
 const fx=run.loadFixture();
 const solver=createTopLeftSolver();
 const log=[];
 const wrapped=p=>{const answer=solver(p);log.push({problem:JSON.parse(JSON.stringify(p)),answer:JSON.parse(JSON.stringify(answer))});return answer;};
 const chart=await run.runChartComparison(fx,wrapped);
 const chartCalls=log.splice(0);
 const pins=await run.runPinScenario(fx,wrapped);
 const pinCalls=log.splice(0);
 write('ecmanim-slot.json',{source,fixture:{rules:fx.rules,pins:fx.pins,dataset:fx.dataset},chart:{native:chart.native,stacking:chart.stacking,constrained:chart.constrained,manual:chart.manual,rects:chart.rects},
  pins:{pinned:pins.pinned,conflict:pins.conflict,recovered:pins.recovered,rects:pins.rects},calls:{chart:chartCalls,pins:pinCalls}});
}
