import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import * as kiwi from '@lume/kiwi';
import init,{compile_gss,LayoutEngine} from '../../dist/wasm/gss_layout.js';
await init({module_or_path:await readFile(new URL('../../dist/wasm/gss_layout_bg.wasm',import.meta.url))});
const snapshot=inputs=>({inputs,root:{inline_start:0,block_start:0,inline_size:2000,block_size:1000},boxes:{},rem:16,em:16,viewport_inline_size:2000,viewport_block_size:1000});
const compile=source=>JSON.parse(compile_gss(source)).layouts[0];
const stats=times=>{const s=[...times].sort((a,b)=>a-b);return {medianMs:s[Math.floor(s.length/2)],p95Ms:s[Math.ceil(s.length*.95)-1],maxMs:s.at(-1),samples:s.length};};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-4,`${a} != ${b}`);
const sourceFor=n=>`@layout .probe explicit { input pointer: number; ${Array.from({length:n},(_,i)=>`var x${i}: number; x${i} == ${24*i} !weak;`).join(' ')} x0 >= 0; x${n-1} <= ${24*n}; x0 == pointer !strong; ${Array.from({length:n-1},(_,i)=>`x${i+1} >= x${i} + 12;`).join(' ')} }`;
const directFor=n=>{
 const solver=new kiwi.Solver(),variables=Array.from({length:n},(_,i)=>new kiwi.Variable(`x${i}`));
 variables.forEach((v,i)=>solver.addConstraint(new kiwi.Constraint(v,kiwi.Operator.Eq,24*i,kiwi.Strength.weak)));
 solver.addConstraint(new kiwi.Constraint(variables[0],kiwi.Operator.Ge,0));
 solver.addConstraint(new kiwi.Constraint(variables[n-1],kiwi.Operator.Le,24*n));
 for(let i=1;i<n;i++)solver.addConstraint(new kiwi.Constraint(variables[i].minus(variables[i-1]),kiwi.Operator.Ge,12));
 solver.addEditVariable(variables[0],kiwi.Strength.strong);
 return {solver,variables};
};
// This closed form solves only this fixed chain, not arbitrary user-authored relations.
const formula=(n,pointer)=>{
 const values=[Math.max(0,Math.min(pointer,24*n-12*(n-1)))];
 for(let i=1;i<n;i++)values.push(Math.max(24*i,values[i-1]+12));
 return values;
};
const report={environment:{node:process.version,platform:process.platform,arch:process.arch},baselinePackage:JSON.parse(await readFile(new URL('./node_modules/@lume/kiwi/package.json',import.meta.url),'utf8')).version,method:'1D ordered chain, gap 12, weak original positions, strong first-item drag, boundary. 20 warmups + 100 samples per implementation; no DOM/paint. Core GSS includes JSON encode/decode. Pointer requests identical. All results checked against closed form. Setup excluded from edit samples.',chain:{},behavior:{},limits:['Synthetic microbenchmark, not an end-to-end editor comparison or production SLA.','Kiwi numeric strengths and GSS strict tiers differ in edge cases; this workload avoids strength crossover.','Closed form is intentionally limited to the fixed ordered chain.','No user interviews or market-demand validation.']};
for(const n of [8,24,48]){
 let start=performance.now();const layout=compile(sourceFor(n));const compileMs=performance.now()-start;
 start=performance.now();const engine=new LayoutEngine(JSON.stringify(layout));const gssSetupMs=performance.now()-start;
 start=performance.now();const direct=directFor(n);const directSetupMs=performance.now()-start;
 const gssTimes=[],directTimes=[],formulaTimes=[];
 const pointers=Array.from({length:120},(_,i)=>(Math.sin(i*.19)+.5)*24*n);
 try{
 for(let i=0;i<pointers.length;i++){
 const pointer=pointers[i];start=performance.now();const expected=formula(n,pointer);const formulaMs=performance.now()-start;
 start=performance.now();const solved=JSON.parse(engine.solve(JSON.stringify(snapshot({pointer}))));const gssMs=performance.now()-start;
 start=performance.now();direct.solver.suggestValue(direct.variables[0],pointer);direct.solver.updateVariables();const values=direct.variables.map(v=>v.value());const directMs=performance.now()-start;
 for(let j=0;j<n;j++){near(solved.values[`x${j}`].value,expected[j]);near(values[j],expected[j]);}
 if(i>=20){gssTimes.push(gssMs);directTimes.push(directMs);formulaTimes.push(formulaMs);}
 }
 report.chain[n]={compileMs,gssSetupMs,directSetupMs,gss:stats(gssTimes),directKiwi:stats(directTimes),formula:stats(formulaTimes)};
 }finally{engine.free();}
}
const run=source=>{const engine=new LayoutEngine(JSON.stringify(compile(source)));try{return JSON.parse(engine.solve(JSON.stringify(snapshot({}))));}finally{engine.free();}};
const tiers=run('@layout .probe { var x: number; x == 0 !strong; x == 100 !weak(1000000); x == 100 !weak(1000000); x == 100 !weak(1000000); }');
const solver=new kiwi.Solver(),x=new kiwi.Variable('x');solver.addConstraint(new kiwi.Constraint(x,kiwi.Operator.Eq,0,kiwi.Strength.strong));for(let i=0;i<3;i++)solver.addConstraint(new kiwi.Constraint(x,kiwi.Operator.Eq,100,kiwi.Strength.weak*1000000));solver.updateVariables();
report.behavior.priorityCrossover={gss:tiers.values.x.value,kiwi:x.value(),note:'Three heavily weighted weak preferences versus one strong. Intentional semantic boundary, not ordinary application evidence.'};near(tiers.values.x.value,0);near(x.value(),100);
const before=compile('@layout .probe { var a: number; var b: number; a >= 0; b >= 0; a + b == 100; a == 70 !strong; }');
const after=compile('@layout .probe { var a: number; var b: number; a >= 0; b >= 0; a + b == 100; }');
const engine=new LayoutEngine(JSON.stringify(before));try{
 const first=JSON.parse(engine.solve(JSON.stringify(snapshot({}))));const second=JSON.parse(engine.replace(JSON.stringify(after),JSON.stringify(snapshot({}))));
 report.behavior.releaseEdit={before:first.values,after:second.values,note:'Internal variables, no DOM measurements or explicit stays. A Session does not inject the prior solution as next-frame preferences.'};
 const good=engine.last_solution();let diagnostic;
 try{engine.replace(JSON.stringify(compile('@layout .probe { var a: number; var b: number; var noise: number; a >= 0; b >= 0; noise == 123; a == 10; b == 20; a == 11; }')),JSON.stringify(snapshot({})));}catch(error){try{diagnostic=JSON.parse(String(error));}catch{diagnostic=String(error);}}
 assert.ok(diagnostic);assert.equal(engine.last_solution(),good);report.behavior.conflict={diagnostic,heldLastSolution:true,note:'Only a == 10 and a == 11 are needed to prove this conflict; inspect related prefix for unrelated rules.'};
}finally{engine.free();}

// Change the graph, rather than merely updating a pointer in a fixed chain.
{
 const n=24,direct=directFor(n),base=compile(sourceFor(n)),pointer=80;
 direct.solver.suggestValue(direct.variables[0],pointer);direct.solver.updateVariables();
 const engine=new LayoutEngine(JSON.stringify(base));
 try{
 engine.solve(JSON.stringify(snapshot({pointer})));
 const extra=new kiwi.Constraint(direct.variables[5].minus(direct.variables[0]),kiwi.Operator.Eq,100);
 let started=performance.now();direct.solver.addConstraint(extra);direct.solver.updateVariables();const addDirectMs=performance.now()-started;
 started=performance.now();const modified=compile(sourceFor(n).replace(/}$/, 'x5 == x0 + 100; }'));const compiledMutationMs=performance.now()-started;
 started=performance.now();const answer=JSON.parse(engine.replace(JSON.stringify(modified),JSON.stringify(snapshot({pointer}))));const replaceGssMs=performance.now()-started;
 const values=direct.variables.map(v=>v.value());near(answer.values.x5.value-answer.values.x0.value,100);near(values[5]-values[0],100);near(values[0],answer.values.x0.value);
 const cost=values=>values.reduce((sum,v,i)=>sum+Math.abs(v-24*i),0);
 near(cost(values),cost(Array.from({length:n},(_,i)=>answer.values[`x${i}`].value)));
 direct.solver.removeConstraint(extra);direct.solver.updateVariables();const restored=JSON.parse(engine.replace(JSON.stringify(base),JSON.stringify(snapshot({pointer}))));
 for(let i=0;i<n;i++){near(restored.values[`x${i}`].value,formula(n,pointer)[i]);near(direct.variables[i].value(),formula(n,pointer)[i]);}
 report.behavior.graphMutation={addDirectMs,compiledMutationMs,replaceGssMs,sameStrongResultAndWeakObjective:true,removalRestoresBaseline:true,note:'Single mutation timing, not a distribution. Fixed-chain formula does not support this additional relationship.'};
 }finally{engine.free();}
}
{
 const stable=run('@layout .probe { var a: number; var b: number; a >= 0; b >= 0; a + b == 100; a == 70 !weak; b == 30 !weak; }');
 report.behavior.explicitStays={a:stable.values.a.value,b:stable.values.b.value};near(stable.values.a.value,70);near(stable.values.b.value,30);
 const layout=compile('@layout .probe { var a: number; var b: number; var noise: number; a >= 0; b >= 0; noise == 123; a == 10; b == 20; a == 11; }');
 let candidates=[...layout.constraints],calls=0;const started=performance.now();
 const infeasible=constraints=>{calls++;const engine=new LayoutEngine(JSON.stringify({...layout,constraints}));try{engine.solve(JSON.stringify(snapshot({})));return false;}catch(error){const diagnostic=JSON.parse(String(error));if(diagnostic.code!=='unsatisfiable')throw error;return true;}finally{engine.free();}};
 for(const candidate of [...candidates]){const reduced=candidates.filter(c=>c!==candidate);if(infeasible(reduced))candidates=reduced;}
 assert.equal(candidates.length,2);for(const candidate of candidates)assert.equal(infeasible(candidates.filter(c=>c!==candidate)),false);
 report.behavior.conflictReduction={ids:candidates.map(c=>c.id),calls,elapsedMs:performance.now()-started,note:'Deletion-based irreducible conflict on this tiny example, not a minimum-cardinality guarantee or implemented library API.'};
}
const packageRoot=new URL('./node_modules/@lume/kiwi/',import.meta.url);const packageJSON=JSON.parse(await readFile(new URL('package.json',packageRoot),'utf8'));
report.directPackage={exports:packageJSON.exports,main:packageJSON.main};
report.coreWasm=JSON.parse(await readFile(new URL('../../dist/metrics.json',import.meta.url),'utf8'));
await mkdir(new URL('../../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../../test-results/usefulness-probe.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
