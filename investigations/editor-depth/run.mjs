import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {cpus} from 'node:os';
import init from '../../dist/wasm/gss_layout.js';
import {solve as javascript} from '../retired-site/editor/engines/javascript.mjs';
import {solve as gss} from '../retired-site/editor/engines/gss.mjs';
import {initialModel,clone,sameGeometry,verify} from '../retired-api/relationships/model.mjs';
import {serve} from '../../site/editor/worker-service.mjs';
import {solvePanels,objective} from './panels-javascript.mjs';
import {createPanels} from './panels-gss.mjs';
await init({module_or_path:await readFile(new URL('../../dist/wasm/gss_layout_bg.wasm',import.meta.url))});
const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,medianMs:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1],maxMs:sorted.at(-1)};};
const report={environment:{node:process.version,cpu:cpus()[0].model,platform:process.platform,date:new Date().toISOString()},panels:{cases:0,geometryDifferences:0,timings:{},examples:[]},behavior:{},scaling:[],limits:['Solver-only timings include JSON transport for GSS; no DOM or worker messaging.','Scaling above 8 cards / 16 rules bypasses the editor validation cap and is an engine stress test, not supported UI capacity.','No independent human comprehension study or physical phone test.']};
const timings={javascript:[],gss:[]};
let seed=716;const random=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
for(const ratio of [[2,1,1],[3,2,1]])for(const selected of [null,0,1,2]){
 const engine=createPanels({ratio,selected});
 try{for(let i=0;i<75;i++){
  const min=[0,1,2].map(()=>40+Math.floor(random()*100));
  const total=min.reduce((a,b)=>a+b,0)+(i===0?-1:Math.floor(random()*900));
  const model={total,min,ratio,selected,target:random()*1400-100,previous:[total*.5,total*.25,total*.25]};
  if(i===0){for(const solve of [solvePanels,engine.solve])assert.throws(()=>solve(model),e=>e.code==='infeasible');report.panels.cases++;continue;}
  let start=performance.now();const a=solvePanels(model);timings.javascript.push(performance.now()-start);
  start=performance.now();const b=engine.solve(model);timings.gss.push(performance.now()-start);
  for(const widths of [a,b]){assert.ok(Math.abs(widths.reduce((x,y)=>x+y,0)-total)<.001);assert.ok(widths.every((v,i)=>v>=min[i]-.001));}
  assert.ok(objective(a,model).every((cost,index)=>Math.abs(cost-objective(b,model)[index])<.001),JSON.stringify({model,a,b,oa:objective(a,model),ob:objective(b,model)}));
  if(a.some((v,i)=>Math.abs(v-b[i])>.001))report.panels.geometryDifferences++;
  report.panels.cases++;
 }}finally{engine.dispose();}
}
for(const [key,times]of Object.entries(timings))report.panels.timings[key]=stats(times.slice(10));
for(const selected of [null,0,1]){
 const model={total:600,min:[80,80,80],ratio:[2,1,1],previous:[300,150,150],selected,target:400};const engine=createPanels(model);
 try{report.panels.examples.push({model,javascript:solvePanels(model),gss:engine.solve(model)});}finally{engine.dispose();}
}
report.panels.boundary={samples:0,maxCoordinateStep:0};
for(const selected of [0,1])for(const start of [78,438]){
 const model={total:600,min:[80,80,80],ratio:[2,1,1],previous:[300,150,150],selected,target:start};
 const engine=createPanels(model);let previous;
 try{for(let i=0;i<240;i++){
  model.target=start+i*.02;const a=solvePanels(model),b=engine.solve(model);
  assert.ok(a.every((value,index)=>Math.abs(value-b[index])<.001));
  if(previous)for(let j=0;j<3;j++)if(Math.abs(b[j]-previous[j])>report.panels.boundary.maxCoordinateStep){report.panels.boundary.maxCoordinateStep=Math.abs(b[j]-previous[j]);report.panels.boundary.witness={selected,target:model.target,before:previous,after:b};}
  previous=b;report.panels.boundary.samples++;
 }}finally{engine.dispose();}
}

for(const [name,solve]of Object.entries({javascript,gss})){
 const base=initialModel(),first=await solve(base);
 const reversed=clone(base);reversed.rules.reverse();const reorderedRules=await solve(reversed);assert.ok(sameGeometry(first.nodes,reorderedRules.nodes));
 const nodesReversed=clone(base);nodesReversed.nodes.reverse();nodesReversed.nodes.find(n=>n.id==='b').y=130;const normal=clone(nodesReversed);normal.nodes.reverse();
 const ordered=await solve(normal),reordered=await solve(nodesReversed);
 const paths=[];for(const y of [40,180]){const start=clone(base);start.nodes[0].y=y;const moved=await solve(start,{id:'a',kind:'move'});const later={...clone(base),nodes:moved.nodes};later.nodes[2].x=450;paths.push((await solve(later,{id:'c',kind:'move'})).nodes);}
 let previous,maxJump=0;const sweep=[];for(let i=0;i<300;i++){const draft=clone(base);draft.nodes[0].x=437+(i<150?i:299-i)*.04;const result=await solve(draft,{id:'a',kind:'move'});verify(draft,result.nodes);const x=result.nodes[0].x;if(previous!=null)maxJump=Math.max(maxJump,Math.abs(x-previous));previous=x;sweep.push(x);}
 assert.ok(maxJump<.041);for(let i=0;i<150;i++)assert.ok(Math.abs(sweep[i]-sweep[299-i])<.001);
 report.behavior[name]={ruleOrderInvariant:true,nodeOrderChangesPreferredY:[ordered.nodes.find(n=>n.id==='a').y,reordered.nodes.find(n=>n.id==='a').y],historyDependentY:paths.map(nodes=>nodes[0].y),boundaryMaxJump:maxJump};
 const conflicting=clone(base);conflicting.rules.push({id:'r4',type:'align-x',from:'a',to:'b',amount:0},{id:'r5',type:'pin-x',from:'c',to:'a',amount:100},{id:'r6',type:'pin-x',from:'c',to:'a',amount:200});
 let answer;globalThis.self={postMessage:value=>{answer=value;}};serve(solve);await self.onmessage({data:{id:1,model:conflicting}});
 assert.equal(answer.status,'rejected');assert.equal(answer.explanationComplete,true);
 const repair={...conflicting,rules:conflicting.rules.filter(r=>r.id!==answer.conflicts[0])};let stillRejected=false;try{await solve(repair);}catch(e){stillRejected=e.code==='infeasible';}assert.ok(stillRejected);
 report.behavior[name].multipleConflicts={reported:answer.conflicts,removingOneStillRejected:stillRejected,elapsedMs:answer.elapsedMs};
}
// Independent dimensions: node count, useful edge density, then duplicate constraints.
for(const count of [3,8,16,20,32])for(const density of ['chain','dense','redundant']){
 const nodes=Array.from({length:count},(_,i)=>({id:`n${i}`,x:32,y:60,width:80,height:80})),rules=[];
 const add=(a,b)=>rules.push({id:`r${rules.length}`,type:'align-y',from:nodes[a].id,to:nodes[b].id,amount:0});
 for(let i=1;i<count;i++)add(i-1,i);
 if(density==='dense')for(let i=0;i<count;i++)for(let j=i+2;j<count;j++)add(i,j);
 if(density==='redundant')for(let repeat=0;repeat<4;repeat++)for(let i=1;i<count;i++)add(i-1,i);
 const model={version:1,width:760,height:420,nodes,rules},row={count,density,rules:rules.length};
 for(const [name,solve]of Object.entries({javascript,gss})){
  const samples=[];try{for(let i=0;i<15;i++){model.nodes[0].y=80+i;const start=performance.now();const result=await solve(model,{id:'n0',kind:'move'});const elapsed=performance.now()-start;assert.ok(result.nodes.every(n=>Math.abs(n.y-(80+i))<.001));if(i>=5)samples.push(elapsed);}row[name]=stats(samples);}catch(error){if(name!=='gss'||count<20||!String(error).includes('Weights must'))throw error;row[name]={error:String(error)};}
 }
 report.scaling.push(row);
}
report.source={};for(const file of ['panels-javascript.mjs','panels-gss.mjs']){const text=await readFile(new URL(file,import.meta.url),'utf8');report.source[file]={bytes:Buffer.byteLength(text),nonblankLines:text.split('\n').filter(s=>s.trim()).length};}
await mkdir(new URL('../../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../../test-results/editor-depth.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
