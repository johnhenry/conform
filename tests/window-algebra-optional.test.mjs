// constrain#1: Window Algebra is an optional peer. Constrain's core, and the adapter's own pure parts, work without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=new URL('../',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('package.json',root),'utf8'));

test('Window Algebra is an optional peer and a dev dependency, never a dependency',()=>{
 assert.match(manifest.peerDependencies['@johnhenry/window-algebra'],/^\^0\.3\.0 \|\| \^0\.4\.0$/);
 assert.deepEqual(manifest.peerDependenciesMeta['@johnhenry/window-algebra'],{optional:true});
 assert.match(manifest.devDependencies['@johnhenry/window-algebra'],/^\^0\.4\.0$/);
 assert.equal(manifest.dependencies['@johnhenry/window-algebra'],undefined);
 assert.deepEqual(manifest.exports['./window-algebra'],{types:'./extensions/window-algebra.d.mts',import:'./extensions/window-algebra.mjs'});
});

test('nothing in the package imports Window Algebra',()=>{
 const dirs=['model','extensions','planners'];
 for(const dir of dirs)for(const file of readdirSync(new URL(`${dir}/`,root))){
  if(!/\.(mjs|mts)$/.test(file))continue;
  const text=readFileSync(new URL(`${dir}/${file}`,root),'utf8');
  assert.doesNotMatch(text,/(?:import|from|require\()\s*['"]@johnhenry\/window-algebra/,`${dir}/${file} imports Window Algebra`);
 }
});

test('the core and the adapter load and work with Window Algebra not installed',()=>{
 const code=`
  import {registerHooks} from 'node:module';
  registerHooks({resolve(specifier,context,next){if(specifier.startsWith('@johnhenry/window-algebra'))throw Object.assign(new Error('not installed: '+specifier),{code:'ERR_MODULE_NOT_FOUND'});return next(specifier,context);}});
  await import('@johnhenry/window-algebra').then(()=>{throw new Error('the hook did not block it')},e=>{if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;});
  const core=await import('@johnhenry/constrain');
  const layout=core.createLayout({bounds:{width:400,height:300},objects:{a:{x:20,y:20,width:100,height:80},b:{x:200,y:20,width:100,height:80}}});
  const done=layout.add(core.equal(layout.refs.a.width,layout.refs.b.width));
  const adapter=await import('@johnhenry/constrain/window-algebra');
  const floating=adapter.floatingWindows({stage:{width:100,height:100}});
  console.log(JSON.stringify({solved:done.ok,policies:floating.policies.map(p=>p.name),links:adapter.readLinks({}).links.length,doc:adapter.checkLinkDocument({kind:'constrain/window-algebra/links',version:1,links:[]}).ok,stage:floating.stage.read().ok}));
 `;
 const run=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:fileURLToPath(root),encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 assert.deepEqual(JSON.parse(run.stdout),{solved:true,policies:['constrain/links','constrain/links:integrity'],links:0,doc:true,stage:true});
});

test('connecting without a manager is a clear error, not a missing module',()=>{
 return import('../extensions/window-algebra.mjs').then(({floatingWindows})=>{
  assert.throws(()=>floatingWindows().connect({}),/Window Algebra manager/);
  assert.throws(()=>floatingWindows({nope:1}),/Unknown floatingWindows option/);
  assert.throws(()=>floatingWindows({weight:0}),/positive/);
 });
});
