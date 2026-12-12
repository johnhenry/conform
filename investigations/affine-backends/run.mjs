import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {cpus} from 'node:os';
import {variable,equal,atLeast,atMost,solveAffine,createAffineSession} from './reference-api.mjs';
import {prepare,residual,validateValues} from '../retired-api/relationships/affine-model.mjs';
const backends=['javascript','wasm'];
const stats=values=>{const s=[...values].sort((a,b)=>a-b);return {samples:s.length,medianMs:s[Math.floor(s.length/2)],p95Ms:s[Math.ceil(s.length*.95)-1],maxMs:s.at(-1)};};
const near=(a,b)=>Math.abs(a-b)<=1e-5+1e-7*Math.max(Math.abs(a),Math.abs(b));
const costs=(rules,values)=>{const m=prepare(rules);return [...['strong','medium','weak'].map(tier=>m.normalized.filter(r=>r.strength===tier).reduce((sum,r)=>sum+r.weight*residual(r,values),0)),m.names.reduce((sum,n)=>sum+Math.abs(values[n]),0)];};
const report={environment:{date:new Date().toISOString(),node:process.version,cpu:cpus()[0].model},tolerance:'abs 1e-5 + rel 1e-7 for geometry and tier objectives; independent required residual validation 1e-7',correctness:{cases:0,statusMismatches:0,objectiveMismatches:0,geometryMismatches:0,legacyWasmMismatches:0,witnesses:[]},cold:{},benchmarks:[],recovery:{},limits:['Local Node solver/API timings, no network or DOM.','Cold measurement is first backend use in one process; fresh timings exclude module initialization.','Fresh and session timings include common preparation and result validation.','No silent fallback; status mismatches, tied optimum choices and numerical errors count against replacement.']};
const x=variable('x'),y=variable('y'),z=variable('z');
for(const backend of backends){const started=performance.now();const answer=await solveAffine([equal(x,42)],{backend});assert.ok(answer.ok);report.cold[backend]=performance.now()-started;}
const {compile_gss,LayoutEngine}=await import('../../dist/wasm/gss_layout.js');
const check=async(name,rules)=>{
 const a=await solveAffine(rules,{backend:'javascript'}),b=await solveAffine(rules,{backend:'wasm'});report.correctness.cases++;
 let legacyEngine,legacy;try{legacyEngine=new LayoutEngine(JSON.stringify(JSON.parse(compile_gss(prepare(rules).source)).layouts[0]));legacy={ok:true,values:Object.fromEntries(Object.entries(JSON.parse(legacyEngine.solve(JSON.stringify({inputs:{},root:{inline_start:0,block_start:0,inline_size:1000,block_size:1000},boxes:{},rem:16,em:16,viewport_inline_size:1000,viewport_block_size:1000}))).values).map(([key,v])=>[key,v.value]))};}catch(error){let diagnostic;try{diagnostic=JSON.parse(String(error));}catch{}legacy={ok:false,reason:diagnostic?.code==='unsatisfiable'?'conflict':'error'};}finally{legacyEngine?.free();}
 if(legacy.ok!==b.ok||(!b.ok&&legacy.reason!==b.reason)||(b.ok&&Object.keys(b.values).some(k=>!near(b.values[k],legacy.values[k]))))report.correctness.legacyWasmMismatches++;
 let kind;if(a.ok!==b.ok||(!a.ok&&a.reason!==b.reason)){kind='status';report.correctness.statusMismatches++;}
 else if(a.ok){const ac=costs(rules,a.values),bc=costs(rules,b.values);if(!ac.every((v,i)=>near(v,bc[i]))){kind='objective';report.correctness.objectiveMismatches++;}else if(!Object.keys(a.values).every(n=>near(a.values[n],b.values[n]))){kind='geometry';report.correctness.geometryMismatches++;}}
 if(kind&&report.correctness.witnesses.length<12)report.correctness.witnesses.push({name,kind,javascript:a,wasm:b,model:prepare(rules).normalized,...(a.ok&&b.ok?{javascriptCosts:costs(rules,a.values),wasmCosts:costs(rules,b.values)}:{})});
 return [a,b];
};
await check('weighted-strength-crossover',[equal(x,0,{strength:'strong'}),...Array.from({length:3},()=>equal(x,100,{strength:'weak',weight:1e6}))]);
await check('normalized-preferences',[equal(x.times(100),1000,{strength:'strong'}),equal(x,20,{strength:'strong',weight:2})]);
for(const scale of [1e-6,1e-3,1,1e3,1e6])await check(`coefficient-scale-${scale}`,[equal(x.times(scale),scale*.25,{strength:'strong'}),equal(x,.75,{strength:'medium'})]);
for(const weight of [1e-9,1e-6,.001,.5,1e6])await check(`weight-scale-${weight}`,[equal(x,10,{strength:'strong',weight}),equal(x,100,{strength:'weak'})]);
await check('signed-values',[equal(x.plus(y),-30),equal(x,-10,{strength:'strong'})]);
await check('infeasible',[equal(x,10),equal(x,11)]);
await check('constant-contradiction',[equal(x.times(0),1)]);
await check('bounded-soft-inequalities',[atLeast(x,0),atMost(x,100),atLeast(x,80,{strength:'strong'}),atMost(x,20,{strength:'medium'})]);
for(const delta of [1e-9,1e-8,1e-7,1e-6,.001])await check(`near-contradiction-${delta}`,[equal(x,0),equal(x,delta)]);
for(const coefficients of [[1,1,1],[1,2,3],[3,2,1],[-1,1,2]])for(const reverse of [false,true]){
 const vs=[x,y,z],rules=[equal(vs.reduce((a,v,i)=>a.plus(v.times(coefficients[i])),x.times(0)),100),...vs.map(v=>atLeast(v,0))];await check(`tied-${coefficients}-${reverse}`,reverse?rules.reverse():rules);
}
let seed=91827;const random=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
for(let i=0;i<240;i++){
 const vs=[x,y,z],rules=vs.flatMap(v=>[atLeast(v,-100),atMost(v,500)]);rules.push(equal(x.plus(y).plus(z),200+Math.floor(random()*200)));
 for(let j=0;j<6;j++){const lhs=vs[j%3].times(1+Math.floor(random()*3)).plus(vs[(j+1)%3]),target=Math.floor(random()*600)-100,strength=['strong','medium','weak'][j%3],weight=1+Math.floor(random()*5);rules.push([equal,atLeast,atMost][Math.floor(random()*3)](lhs,target,{strength,weight}));}
 await check(`seeded-${i}`,rules);
}
const chain=(n,target,variant=0)=>{
 const vs=Array.from({length:n},(_,i)=>variable(`v${i}`));return [...vs.map((v,i)=>equal(v,24*i,{strength:'weak'})),atLeast(vs[0],0),atMost(vs.at(-1),24*n),...vs.slice(1).map((v,i)=>atLeast(v,vs[i].plus(12))),equal(vs[0],target,{strength:'strong'}),...(variant?[atLeast(vs.at(-1),vs[0].plus(18*(n-1)))]:[])];
};
for(const n of [3,8,16])for(const workload of ['rhs-edits','graph-edits']){
 const cases=Array.from({length:70},(_,i)=>chain(n,Math.sin(i*.19)*n*12,workload==='graph-edits'?i%2:0));
 const row={n,workload};const outputs={};
 for(const backend of (n===8?['wasm','javascript']:backends)){
  outputs[backend]=[];row[backend]={};
  for(const mode of ['fresh','session']){
   const session=createAffineSession({backend}),times=[];try{
    for(let i=0;i<cases.length;i++){const start=performance.now();const answer=mode==='fresh'?await solveAffine(cases[i],{backend}):await session.replace(cases[i]);const elapsed=performance.now()-start;assert.ok(answer.ok,JSON.stringify({backend,mode,n,i,answer}));if(i>=10)times.push(elapsed);if(mode==='session')outputs[backend].push(answer.values);}
   }finally{session.dispose();}row[backend][mode]=stats(times);
  }
 }
 row.geometryMismatches=outputs.javascript.filter((v,i)=>Object.keys(v).some(k=>!near(v[k],outputs.wasm[i][k]))).length;
 report.benchmarks.push(row);
}
const {createBackend:createJavaScript}=await import('../retired-api/relationships/affine-javascript.mjs');
report.incrementalPrototype=[];
for(const n of [3,8,16]){
 const solver=createJavaScript({reuseTableau:true}),times=[];
 try{for(let i=0;i<70;i++){const rules=chain(n,Math.sin(i*.19)*n*12);const start=performance.now(),model=prepare(rules),values=solver.solve(model);validateValues(model,values);if(i>=10)times.push(performance.now()-start);}}
 finally{solver.dispose();}
 report.incrementalPrototype.push({n,stats:stats(times),note:'Internal tableau-reuse strategy, same preparation/validation; no public session promise overhead.'});
}
for(const backend of backends){const s=createAffineSession({backend});try{
 const accepted=await s.replace([equal(x,10)]),bad=await s.replace([equal(x,10),equal(x,20)]);assert.ok(accepted.ok);assert.equal(bad.reason,'conflict');assert.deepEqual(s.values,{x:10});assert.deepEqual(bad.values,{x:10});
 const recovered=await s.replace([equal(x,30)]);assert.ok(recovered.ok);assert.deepEqual(s.values,{x:30});report.recovery[backend]={held:true,recovered:true};
}finally{s.dispose();}}
report.defaultSwitchAllowed=report.correctness.statusMismatches+report.correctness.objectiveMismatches+report.correctness.geometryMismatches+report.correctness.legacyWasmMismatches===0&&report.benchmarks.every(r=>r.geometryMismatches===0&&r.javascript.session.medianMs<r.wasm.session.medianMs);
await mkdir(new URL('../../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../../test-results/affine-backends.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
