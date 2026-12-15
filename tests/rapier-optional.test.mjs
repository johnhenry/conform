// Rapier is an optional peer for the physics extension. The peer range covers every Rapier
// line the worker is tested against (0.19, 0.20, 0.21), so apps that pin an older Rapier
// (ecmanim 0.18 uses 0.19) install without --legacy-peer-deps.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=new URL('../',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('package.json',root),'utf8'));
const PEER='@dimforge/rapier2d-compat';
const LINES={'0.19':'rapier2d-compat-0.19','0.20':'rapier2d-compat-0.20','0.21':PEER};

test('Rapier is an optional peer covering 0.19, 0.20 and 0.21',()=>{
 assert.equal(manifest.peerDependencies[PEER],'^0.19.0 || ^0.20.0 || ^0.21.0');
 assert.deepEqual(manifest.peerDependenciesMeta[PEER],{optional:true});
 assert.equal(manifest.dependencies?.[PEER],undefined);
 assert.match(manifest.devDependencies[PEER],/^\^0\.21\.0$/);
 assert.equal(manifest.devDependencies[LINES['0.19']],'npm:@dimforge/rapier2d-compat@0.19.3');
 assert.equal(manifest.devDependencies[LINES['0.20']],'npm:@dimforge/rapier2d-compat@0.20.0');
});

const runWorker=alias=>{
 const code=`
  import {registerHooks} from 'node:module';
  const alias=${JSON.stringify(alias)};
  registerHooks({resolve(specifier,context,next){return next(specifier===${JSON.stringify(PEER)}?alias:specifier,context);}});
  const out=await new Promise(resolve=>{
   globalThis.self=globalThis; globalThis.postMessage=resolve;
   import('./extensions/physics.worker.mjs').then(()=>self.onmessage({data:{
    gravity:{x:0,y:-9.81},steps:120,dt:1/60,record:true,
    bodies:[{id:'floor',fixed:true,x:0,y:0,width:200,height:2},{id:'box',fixed:false,x:0,y:20,width:4,height:4,velocity:{x:1,y:0}}]
   }}));
  });
  console.log(JSON.stringify(out));
 `;
 const run=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:fileURLToPath(root),encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 return JSON.parse(run.stdout.trim().split('\n').at(-1));
};

for(const [line,alias] of Object.entries(LINES)){
 test(`the physics worker simulates with Rapier ${line}`,()=>{
  const out=runWorker(alias);
  assert.equal(out.status,'simulated',out.message);
  const box=out.bodies.find(b=>b.id==='box'),floor=out.bodies.find(b=>b.id==='floor');
  assert.equal(floor.y,0);
  assert.ok(box.y<20&&box.y>2,`box fell onto the floor (y=${box.y})`);
  assert.ok(box.x>0,'initial velocity moved the box');
  assert.ok(out.frames.length>2);
 });
}
