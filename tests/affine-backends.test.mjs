import {test} from 'node:test';
import assert from 'node:assert/strict';
import {variable,equal,atLeast,solveAffine,createAffineSession,DEFAULT_AFFINE_BACKEND} from '../investigations/retired-api/relationships/affine.mjs';
for(const backend of ['javascript']){
 test(`${backend}: strict tiers, normalized preferences and signed values`,async()=>{
  const x=variable('x'),y=variable('y');
  const crossover=await solveAffine([equal(x,0,{strength:'strong'}),...Array.from({length:3},()=>equal(x,100,{strength:'weak',weight:1e6}))],{backend});assert.ok(crossover.ok);assert.equal(crossover.values.x,0);
  const normalized=await solveAffine([equal(x.times(100),1000,{strength:'strong'}),equal(x,20,{strength:'strong',weight:2})],{backend});assert.ok(normalized.ok);assert.equal(normalized.values.x,20);
  assert.deepEqual((await solveAffine([equal(x.plus(y),-30),equal(x,-10,{strength:'strong'})],{backend})).values,{x:-10,y:-20});
 });
 test(`${backend}: maximum constraint count does not overflow parameter bindings`,async()=>{const x=variable('x');const answer=await solveAffine(Array.from({length:256},()=>equal(x,42)),{backend});assert.ok(answer.ok,answer.message);assert.equal(answer.values.x,42);});
 test(`${backend}: repeated edits, failure retention, queued ordering, disposal`,async()=>{
  const x=variable('x'),y=variable('y'),session=createAffineSession({backend});
  try{
   for(let i=0;i<30;i++){const answer=await session.replace([equal(x.plus(y),600),atLeast(x,80),atLeast(y,80),equal(x,100+i,{strength:'strong'})]);assert.ok(answer.ok);assert.equal(answer.values.x,100+i);}
   const before=session.values;const bad=await session.replace([equal(x,0),equal(x,1)]);assert.equal(bad.reason,'conflict');assert.deepEqual(bad.values,before);assert.deepEqual(session.values,before);
   const first=session.replace([equal(x,40)]),invalid=session.replace([]),last=session.replace([equal(x,50)]);assert.equal((await first).values.x,40);assert.equal((await invalid).values.x,40);assert.equal((await last).values.x,50);
   const copy=session.values;copy.x=-1;assert.equal(session.values.x,50);
  }finally{session.dispose();}
  assert.equal((await session.replace([equal(x,1)])).reason,'error');
  const early=createAffineSession({backend}),pending=early.replace([equal(x,9)]);early.dispose();assert.equal((await pending).reason,'error');
 });
}
test('JavaScript is the only backend; migration behavior is explicit',async()=>{
 assert.equal(DEFAULT_AFFINE_BACKEND,'javascript');const x=variable('x'),y=variable('y'),z=variable('z');
 const result=await solveAffine([equal(x.plus(y).plus(z),100),atLeast(x,0),atLeast(y,0),atLeast(z,0)]);
 assert.ok(result.ok);assert.deepEqual(result.values,{x:100,y:0,z:0});
 assert.equal((await solveAffine([equal(x,0),equal(x,1e-8)])).reason,'conflict');
 assert.equal((await solveAffine([equal(x,1)],{backend:'wasm'})).reason,'invalid');
 assert.throws(()=>createAffineSession({backend:'wasm'}),/JavaScript-only/);
});
test('default affine API works without WebAssembly in the runtime',async()=>{
 const {execFile}=await import('node:child_process');const {promisify}=await import('node:util');
 const moduleUrl=new URL('../investigations/retired-api/relationships/affine.mjs',import.meta.url).href;
 const script=`globalThis.WebAssembly=undefined; const {variable,equal,solveAffine,createAffineSession}=await import(${JSON.stringify(moduleUrl)}); const x=variable('x'); const result=await solveAffine([equal(x,42)]); if(!result.ok||result.values.x!==42)throw Error(JSON.stringify(result)); const session=createAffineSession(); try{const next=await session.replace([equal(x,43)]);if(!next.ok||next.values.x!==43)throw Error(JSON.stringify(next));}finally{session.dispose();}`;
 await promisify(execFile)(process.execPath,['--input-type=module','-e',script]);
});
