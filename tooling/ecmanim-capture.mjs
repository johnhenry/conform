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
 const {Rectangle,Dot}=await load('src/index.ts');
 const fps=30,frames=30,frame={x:-7.111111,y:-4,width:14.222222,height:8};
 const probe=new Text('Flipper',{fontSize:.5}),size=M.measureBounds(probe,{camera:new Camera()}).collision.rect;
 const label={width:size.width,height:size.height};
 const wall=(x,y,w,h)=>({id:'wall',rect:{x,y,width:w,height:h}});
 const scenes={
  // an anchor in the middle and a full-height wall that blocks the right side on even frames and the left side on odd frames: every still is valid, and a steady side (above) exists
  alternating:{samples:Array.from({length:frames},(_,i)=>({time:i/fps,labels:[{id:'Flipper',rect:{x:0,y:0,...label},anchor:{x:0,y:-.5}}],
   obstacles:[i%2===0?wall(1.3,-4,5,8):wall(-6.3,-4,5,8)]})),
   strategies:{naive:{strategy:'frame-local',weights:{sideSwitch:0,smooth:0}},frameLocal:{strategy:'frame-local'},lookahead:{strategy:'lookahead',window:6},sequence:{strategy:'sequence'}}},
  // full-height walls alternate between the two sides and only left and right are allowed: no vertical escape, so every frame forces the other side
  forced:{samples:Array.from({length:frames},(_,i)=>({time:i/fps,labels:[{id:'Flipper',rect:{x:0,y:0,...label},anchor:{x:0,y:-.5}}],
   obstacles:[i%2===0?wall(1.4,-4,5,8):wall(-6.4,-4,5,8)]})),
   plan:{sides:['right','left']},
   strategies:{frameLocal:{strategy:'frame-local'},lookahead:{strategy:'lookahead',window:6}}}
 };
 const result={source,fps,frames,scenes:{}};
 for(const [sceneName,def] of Object.entries(scenes)){
  result.scenes[sceneName]={};
  for(const [name,opts] of Object.entries(def.strategies)){
   const plan=planLabelMotion({frame,samples:def.samples,gap:.1,...(def.plan??{}),...opts});
   if(!plan.ok)throw new Error(`${sceneName}/${name}: ${plan.message}`);
   const baked=bakePlacements({times:plan.samples.map(s=>s.time),solveAt:t=>({Flipper:plan.samples.find(s=>Math.abs(s.time-t)<1e-9).placements[0].rect}),source:{fingerprint:'motion'},solver:{fingerprint:name}});
   const track=createBakedTrack(baked.bake);
   // the wall is a real ecmanim shape that follows the obstacle of each frame, so ecmanim itself judges clearance (text-overlap, crossing, covered); nothing is exempted
   const anchor=new Dot({radius:.05}).moveTo([0,-.5,0]);
   const flipper=new Text('Flipper',{fontSize:.5});
   const block=new Rectangle({width:1,height:1});block.setFill('#888888',1);
   const factory=async()=>{
    const s=new Scene({fps});
    s.construct=async function(){
     this.add(anchor,flipper,block);
     let n=0;
     const place=()=>{
      const k=Math.min(n,frames-1),r=track.at(k/fps).rects.Flipper,o=def.samples[k].obstacles[0].rect;n++;
      flipper.moveTo([r.x+r.width/2,r.y+r.height/2,0]);
      block.stretchToFitWidth?.(o.width);block.stretchToFitHeight?.(o.height);block.moveTo([o.x+o.width/2,o.y+o.height/2,0]);
     };
     flipper.addUpdater(place);
     await this.wait((frames-1)/fps);
    };
    return s;
   };
   // the wall moves by design, so a label-versus-wall side flip is the scene's own; everything else (label jitter, abrupt moves, overlap, crossing, covering) is judged
   const report=await M.inspectMotion(null,{sceneFactory:factory,exempt:[{checks:['side-flip'],ids:[M.mobjectId(flipper),M.mobjectId(block)],reason:'the wall moves by design'},{checks:['jitter','abrupt-move'],ids:[M.mobjectId(block)],reason:'the wall moves by design'}]});
   result.scenes[sceneName][name]={sideSwitches:plan.metrics.sideSwitches,displacement:plan.metrics.displacement,objective:plan.metrics.objective,infeasible:plan.infeasible.length,
    problems:report.problems.map(p=>({check:p.check,severity:p.severity,occurrences:p.occurrences,samples:p.samples})),proof:report.proof,note:report.note};
  }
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

 // the binding's lifecycle against the REAL hook: attach, pause, resume, hold (freeze), unhold, detach, re-attach and Symbol.dispose, each judged by what the hook and the scene did
 const life=await (async()=>{
  const ms=['Alpha','Beta','Gamma'].map((t,i)=>{const m=new Text(t,{fontSize:.5});m.shift([0,[0,-1,-2][i],0]);return m;});
  const ids=ms.map(m=>M.mobjectId(m));
  const binding=createBinding({rules:{stack:(sc,ctx)=>[below(sc.ref(ids[1]),sc.ref(ids[0]),{gap:ctx.params.gap,name:'stack:1'}),below(sc.ref(ids[2]),sc.ref(ids[1]),{gap:ctx.params.gap,name:'stack:2'})]},parameters:{gap:.3}});
  const rect=m=>M.measureBounds(m,{camera}).collision.rect;
  const gap=()=>{const a=rect(ms[0]),b=rect(ms[1]);return a.y-(b.y+b.height);};
  const y=()=>ms.map(m=>m.getCenter()[1]);
  const log={};let hook;
  const factory=async()=>{
   const s=new Scene({fps:10});
   s.construct=async function(){
    this.add(...ms);
    ms[0].addUpdater((m,dt)=>m.shift([0,-0.3*dt,0]));
    const a=binding.attach(M.attachPlacementHook,this,{targets:ms});
    hook=a.hook;log.attach={ok:a.ok,state:hook.state};
    await this.wait(.5);log.attached={gap:gap(),state:hook.state};
    log.again=binding.attach(M.attachPlacementHook,this,{targets:ms}).reason;
    binding.pause();const p0=y();await this.wait(.5);log.paused={state:hook.state,alphaMoved:p0[0]-y()[0],gap:gap()};
    binding.resume();await this.wait(.3);log.resumed={state:hook.state,gap:gap()};
    binding.hold();const h0=y();await this.wait(.5);log.held={state:hook.state,moved:y().map((v,i)=>v-h0[i])};
    binding.unhold();await this.wait(.3);log.unheld={state:hook.state,gap:gap()};
    const d=binding.detach();log.detached={outcome:d.outcome,state:hook.state};
    const d0=y();await this.wait(.3);log.free={alphaMoved:d0[0]-y()[0]};
    log.second=binding.detach().outcome;
    const again=binding.attach(M.attachPlacementHook,this,{targets:ms});const h2=again.hook;
    await this.wait(.2);
    binding[Symbol.dispose]();log.disposed={disposed:binding.disposed,hookState:h2.state,retained:binding.retained};
    binding.dispose();
   };
   return s;
  };
  await seek.recordScene(null,{sceneFactory:factory});
  return log;
 })();

 // a rendered comparison: the live binding in the real hook against its BAKE replayed with no solver and no hook, both rendered by ecmanim's canvas renderer, frame by frame
 const rendered=await (async()=>{
  const {createCanvas}=await import(pathToFileURL(join(root,'node_modules/@napi-rs/canvas/index.js')).href);
  const {CanvasRenderer}=await load('src/renderer/CanvasRenderer.ts');
  const times=frames.map(f=>f.time);
  const baked=bakePlacements({times,solveAt:t=>frames[times.findIndex(x=>Math.abs(x-t)<1e-9)].rects,source:{fingerprint:'render-scene'},solver:{fingerprint:'binding'}});
  const track=createBakedTrack(baked.bake);
  const replay=build();
  const replayFactory=async()=>{
   const s=new Scene({fps:10});
   s.construct=async function(){
    this.add(...replay.ms);
    ms=replay.ms;
    let n=0;
    replay.ms[0].addUpdater(()=>{
     const t=times[Math.min(n,times.length-1)];n++;
     const want=track.at(t).rects;
     replay.ms.forEach((m,i)=>{const cur=M.measureBounds(m,{camera}).collision.rect,w=want[run.ids[i]];m.shift([w.x-cur.x,w.y-cur.y,0]);});
    });
    await this.wait(1);
   };
   return s;
  };
  let ms;
  const rec2=await seek.recordScene(null,{sceneFactory:replayFactory});
  const W=320,H=180,canvas=createCanvas(W,H),ctx=canvas.getContext('2d');
  const cam=new Camera();cam.pixelWidth=W;cam.pixelHeight=H;
  const draw=snap=>{const r=new CanvasRenderer(ctx,cam);r.renderScene(snap.mobjects);return ctx.getImageData(0,0,W,H).data;};
  let maxDiff=0,differing=0,total=0,maxBounds=0,compared=0,ink=0;
  const n=Math.min(rec.frameCount,rec2.frameCount);
  for(let f=0;f<n;f++){
   const a=draw(rec.snapshot(f)),b=draw(rec2.snapshot(f));
   for(let k=0;k<a.length;k+=4){total++;if(a[k]!==a[0]||a[k+1]!==a[1]||a[k+2]!==a[2])ink++;let d=0;for(let c=0;c<4;c++)d=Math.max(d,Math.abs(a[k+c]-b[k+c]));if(d>0)differing++;maxDiff=Math.max(maxDiff,d);}
   const live=rectsOf(rec.snapshot(f).mobjects,run.ids),baked2=rectsOf(rec2.snapshot(f).mobjects,run.ids);
   for(const id of run.ids)for(const k of ['x','y','width','height']){maxBounds=Math.max(maxBounds,Math.abs(live[id][k]-baked2[id][k]));}
   compared++;
  }
  return {frames:compared,pixels:total,differingPixels:differing,inkPixels:ink,maxChannelDifference:maxDiff,maxBoundsDeviation:maxBounds,size:{width:W,height:H}};
 })();
 write('ecmanim-binding.json',{source,lifecycle:life,rendered,frame:{x:-7.111111,y:-4,width:14.222222,height:8},ids:run.ids,frames,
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
