// Capture real ecmanim output as fixtures for the ecmanim entry. Constrain never imports ecmanim in its package code;
// this script is the one place that does, by path, and it only runs when you point it at a checkout.
//
//   node tooling/ecmanim-capture.mjs <ecmanim-checkout> measure [out-dir]  # real measureBounds / measureText / measureAnchors  -> tests/fixtures/ecmanim-measured.json
//   node tooling/ecmanim-capture.mjs <ecmanim-checkout> slot [out-dir]     # ecmanim's comparison example with constrain plugged in -> tests/fixtures/ecmanim-slot.json
//
// `measure` needs a checkout with the measurement API (main). `slot` needs one that has `examples/measure-compare` and
// `adaptTopLeftSolver` (ecmanim PR #213, until it merges). Node 26 runs ecmanim's TypeScript directly. Needs `npm ci` in the checkout.
// The tests read the captured files; `tests/ecmanim-real.test.mjs` can also run against a live checkout when ECMANIM_CHECKOUT is set.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createLabelPlacer,createTopLeftSolver} from '../extensions/ecmanim.mjs';

const [,, checkoutArg,mode='measure',outDir]=process.argv;
if(!checkoutArg||!['measure','slot'].includes(mode)){console.error('usage: node tooling/ecmanim-capture.mjs <ecmanim-checkout> [measure|slot] [out-dir]');process.exit(2);}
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
