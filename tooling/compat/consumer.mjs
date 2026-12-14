// Runs inside a throwaway consumer that installed one build of each core. It prints one JSON document: a list of checks, each
// `pass`, `fail`, `unsupported` (the installed release is older than the capability, or outside the documented peer range: not a regression) or `skipped` (with why).
// constrain#16. It never imports a package it was not told is installed.
//
// `unsupported` is decided by comparing versions and nothing else: not by an error message, not by detecting whether an export exists.
// FEATURES names the first published release that has each capability (`null`: in no published release yet). A published build older than that
// is `unsupported` for it; a development build (a checkout, a branch) and any release at or past that version is expected to have it, and a
// build that lacks what its version says it has is a `fail`. When a release ships a feature, set its `since` here.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import path from 'node:path';
const run=promisify(execFile),require=createRequire(path.join(process.cwd(),'noop.js'));
const spec=JSON.parse(process.argv[2]??'{}');   // { constrain: bool, windowAlgebra: bool, ecmanim: bool, builds: { constrain, windowAlgebra }: 'development' | 'published' }
const {default:semver}=await import('semver');
import {FEATURES,lacking} from './classify.mjs';
const checks=[];
const note=(name,status,detail)=>checks.push({name,status,...(detail===undefined?{}:{detail})});
const attempt=async(name,fn)=>{try{const out=await fn();if(out&&out.unsupported)note(name,'unsupported',out.unsupported);else if(out&&out.skipped)note(name,'skipped',out.skipped);else note(name,'pass',out);}catch(error){note(name,'fail',String(error?.stack??error).split('\n').slice(0,4).join(' | '));}};
/** Set when the installed Window Algebra is outside the range this Constrain documents: a failure between the two is then outside the documented support. */
let outside=null;
const attemptCross=async(name,fn)=>{
 try{const out=await fn();if(out&&out.unsupported)note(name,'unsupported',out.unsupported);else if(out&&out.skipped)note(name,'skipped',out.skipped);else note(name,'pass',out);}
 catch(error){const detail=String(error?.stack??error).split('\n').slice(0,4).join(' | ');if(outside)note(name,'unsupported',`outside the documented support (${outside}): ${detail}`);else note(name,'fail',detail);}
};
const installed=name=>{const dir=path.join(process.cwd(),'node_modules',...name.split('/'));return existsSync(path.join(dir,'package.json'))?dir:null;};
const readJson=async file=>JSON.parse(await readFile(file,'utf8'));
const exportsOf=async dts=>{
 const ts=await import('typescript');const api=ts.default??ts;
 const program=api.createProgram([dts],{module:api.ModuleKind.NodeNext,moduleResolution:api.ModuleResolutionKind.NodeNext,target:api.ScriptTarget.ES2022,skipLibCheck:true,noEmit:true,strict:true});
 const checker=program.getTypeChecker(),source=program.getSourceFile(dts);
 const symbol=checker.getSymbolAtLocation(source);
 if(!symbol)return [];
 return checker.getExportsOfModule(symbol).filter(s=>s.flags&api.SymbolFlags.Value).map(s=>s.name).sort();
};
/** Why `feature` is not expected in the installed build (a version comparison, see classify.mjs), or `null` when it is expected. */
const notYet=async feature=>{
 const {package:name}=FEATURES[feature];
 const key=name==='@johnhenry/constrain'?'constrain':'windowAlgebra',dir=installed(name);
 if(!dir)return `${name} is not installed`;
 const {version}=await readJson(path.join(dir,'package.json'));
 return lacking(feature,{build:spec.builds?.[key],version,semver});
};
const entriesOf=pkg=>Object.entries(pkg.exports??{}).filter(([,v])=>v&&typeof v==='object'&&v.import&&v.types);

// ---- 1. every entry point loads, and its runtime exports are exactly what its declarations say
for(const name of ['@johnhenry/constrain','@johnhenry/window-algebra']){
 const dir=installed(name);
 if(!dir){note(`${name}: installed`,'skipped','not part of this combination');continue;}
 const pkg=await readJson(path.join(dir,'package.json'));
 note(`${name}: version`,'pass',pkg.version);
 if(name==='@johnhenry/constrain'&&spec.windowAlgebra){
  const range=pkg.peerDependencies?.['@johnhenry/window-algebra'];const wa=await readJson(path.join(installed('@johnhenry/window-algebra'),'package.json'));
  const lacks=await notYet('a declared peer range of Window Algebra');
  if(lacks)note('peer range of Window Algebra satisfied','unsupported',lacks);
  else if(range===undefined)note('peer range of Window Algebra satisfied','fail','this Constrain should declare a peer range of Window Algebra and does not');
  else{
   // Outside the documented support is not a regression; inside it, a mismatch cannot happen.
   const inside=semver.satisfies(wa.version,range,{includePrerelease:true});
   if(!inside)outside=`${wa.version} against ${range}`;
   note('peer range of Window Algebra satisfied',inside?'pass':'unsupported',inside?`constrain asks for ${range}, installed ${wa.version}`:`${wa.version} is outside the documented support (constrain asks for ${range})`);
  }
 }
 for(const [entry,target] of entriesOf(pkg)){
  const id=entry==='.'?name:`${name}/${entry.slice(2)}`;
  await attempt(`${id}: runtime exports match declarations`,async()=>{
   if(/browser|^\.\/(css|sync|ecmanim)/.test(entry)&&name!=='@johnhenry/constrain')return {skipped:'browser entry (needs a DOM)'};
   const runtime=Object.keys(await import(id)).sort();
   const declared=await exportsOf(path.join(dir,target.types));
   const missingFromRuntime=declared.filter(n=>!runtime.includes(n)),missingFromTypes=runtime.filter(n=>!declared.includes(n));
   assert.deepEqual({missingFromRuntime,missingFromTypes},{missingFromRuntime:[],missingFromTypes:[]},`${id}`);
   return {exports:runtime.length};
  });
 }
}

// ---- 2. strict types: numeric rectangles both ways, expression separation, handler inference
const tscRun=async file=>{
 const tsc=path.join(process.cwd(),'node_modules/typescript/bin/tsc');
 try{await run(process.execPath,[tsc,'--noEmit','--strict','--module','NodeNext','--moduleResolution','NodeNext','--target','ES2022','--skipLibCheck','false','--lib','esnext,dom',file],{cwd:process.cwd()});return null;}
 catch(error){return String(error.stdout??error.message);}
};
await attemptCross('types: numeric Rect assignability, expression separation, handler inference (tsc --strict)',async()=>{
 if(!spec.constrain||!spec.windowAlgebra)return {skipped:'needs both packages'};
 const out=await tscRun('types.mts');
 if(out===null)return 'compiled';
 throw new Error(out.split('\n').slice(0,6).join(' | '));
});
await attempt('types: a listener receives the previous value (this release)',async()=>{
 if(!spec.constrain)return {skipped:'constrain not installed'};
 const lacks=await notYet('the previous value passed to a listener');
 if(lacks)return {unsupported:lacks};
 const out=await tscRun('types-current.mts');
 if(out===null)return 'compiled';
 throw new Error(out.split('\n').slice(0,6).join(' | '));
});

// ---- 3. the adapter against Window Algebra: simulation, rollback, undo, serialization, RTL, repeated edits, disposal
const adapterCheck=async()=>{
 if(!spec.constrain)return {skipped:'constrain not installed'};
 const noEntry=await notYet('the window-algebra entry');
 if(noEntry)return {unsupported:noEntry};
 const adapter=await import('@johnhenry/constrain/window-algebra');
 if(!spec.windowAlgebra)return {skipped:'Window Algebra not installed (the adapter must still load: it did)'};
 const noSlot=await notYet('the extension-data slot');
 if(noSlot)return {unsupported:noSlot};
 const WA=await import('@johnhenry/window-algebra');
 const floating=adapter.floatingWindows({stage:{width:1000,height:600}});
 const make=(history=true)=>{
  const wm=WA.createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history});
  wm.create({id:'a',mode:'floating',placement:{x:20,y:40,width:300,height:200}});wm.create({id:'b',mode:'floating',placement:{x:400,y:70,width:300,height:200}});
  return {wm,connection:floating.connect(wm)};
 };
 const place=(wm,id)=>({...wm.getState().windows[id].placement});
 const out=[];
 { // linking, repeated edits, and the pair holds from both sides
  const {wm,connection}=make();
  assert.equal(connection.add({id:'pair',members:['a','b'],gap:24}).ok,true);
  for(let i=0;i<5;i+=1){wm.move('a',{x:20+i*30,y:40+i*10});const a=place(wm,'a'),b=place(wm,'b');assert.ok(Math.abs(b.x-(a.x+a.width+24))<1e-6&&Math.abs(a.y-b.y)<1e-6);}
  wm.resize('b',{width:420});assert.ok(Math.abs(place(wm,'a').width-420)<1e-6);
  out.push('link, repeated edits');
 }
 { // simulation changes nothing; the committed result agrees
  const {wm,connection}=make();connection.add({id:'pair',members:['a','b'],gap:24});
  const before=JSON.stringify(wm.getState());
  const dry=connection.preview({type:'window/move',id:'a',x:200,y:100});
  assert.equal(dry.ok,true);assert.equal(JSON.stringify(wm.getState()),before);
  wm.move('a',{x:200,y:100});assert.deepEqual(place(wm,'b'),dry.moves.find(m=>m.id==='b').to);
  out.push('simulation');
 }
 { // rollback: a refused edit leaves state and history alone (negative path)
  const {wm,connection}=make();connection.add({id:'pair',members:['a','b'],gap:24});
  wm.dispatch({type:'window/set-constraints',id:'b',constraints:{minWidth:600}});
  const states=JSON.stringify(wm.getState()),log=wm.log.length;
  const refused=wm.resize('a',{width:900});
  if(refused.ok)throw new Error('a placement no link can live with was accepted');
  assert.equal(JSON.stringify(wm.getState()),states);assert.equal(wm.log.length,log);
  const bad=connection.update('pair',{gap:5000});
  assert.equal(bad.ok,false);assert.equal(bad.category,'conflict');assert.equal(typeof bad.reason,'string');
  out.push('rollback and refusal');
 }
 { // undo and redo take a link edit and its placements together
  const {wm,connection}=make();
  connection.add({id:'pair',members:['a','b'],gap:24});assert.equal(connection.links.length,1);
  wm.undo();assert.equal(connection.links.length,0);assert.deepEqual(place(wm,'b'),{x:400,y:70,width:300,height:200});
  wm.redo();assert.equal(connection.links.length,1);
  out.push('undo and redo');
 }
 { // serialization: snapshot, JSON, a fresh manager; replay
  const {wm,connection}=make();connection.add({id:'pair',members:['a','b'],gap:24});wm.move('a',{x:90,y:90});
  const saved=wm.serialize(),other=make();
  assert.equal(other.connection.restore(saved).ok,true);assert.deepEqual(place(other.wm,'b'),place(wm,'b'));
  assert.equal(adapter.readLinks(other.wm.getState()).links.length,1);
  const replayed=WA.replay(wm.origin,wm.log,wm.extensions,{extensionData:floating.extensionData});
  assert.deepEqual(adapter.readLinks(replayed.state??replayed).links.map(l=>l.id),['pair']);
  assert.equal(other.connection.restore('{not json').ok,false);
  out.push('serialization and replay');
 }
 { // right to left: placements are logical, the link holds
  const wm=WA.createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true,state:WA.createState?.({config:{direction:'rtl'}})});
  wm.create({id:'a',mode:'floating',placement:{x:20,y:40,width:300,height:200}});wm.create({id:'b',mode:'floating',placement:{x:400,y:70,width:300,height:200}});
  const connection=floating.connect(wm);connection.add({id:'pair',members:['a','b'],gap:24});wm.move('a',{x:50});
  const a=place(wm,'a'),b=place(wm,'b');assert.ok(Math.abs(b.x-(a.x+a.width+24))<1e-6);
  out.push('right to left');
 }
 { // cancellation, stale ids, teardown
  const {wm,connection}=make();connection.add({id:'pair',members:['a','b'],gap:24});
  const edit=wm.beginEdit('a',{kind:'move'});edit.update({dx:100,dy:20});edit.cancel();assert.deepEqual(place(wm,'a'),{x:20,y:40,width:300,height:200});
  const handle=connection.link('pair');connection.remove('pair');assert.equal(handle.exists,false);assert.equal(connection.remove('pair').reason,'unknown-link');
  connection.dispose();connection.dispose();assert.equal(connection.closed,true);assert.equal(connection.add({members:['a','b']}).reason,'disposed');
  out.push('cancellation, stale ids and disposal');
 }
 return out.join('; ');
};
await attemptCross('adapter against Window Algebra',adapterCheck);

// ---- 4. features of this release, each only where the installed Constrain has it
await attemptCross('persistent snap, inspect and groups (this release)',async()=>{
 if(!spec.constrain||!spec.windowAlgebra)return {skipped:'needs both packages'};
 const noEntry=await notYet('the window-algebra entry');
 if(noEntry)return {unsupported:noEntry};
 const noSlot=await notYet('the extension-data slot');
 if(noSlot)return {unsupported:noSlot};
 const adapter=await import('@johnhenry/constrain/window-algebra');
 const WA=await import('@johnhenry/window-algebra');
 const floating=adapter.floatingWindows({stage:{width:1000,height:600}});
 const wm=WA.createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true});
 for(const [id,x] of [['a',20],['b',420],['c',700]])wm.create({id,title:`Terminal ${id}`,mode:'floating',placement:{x,y:40,width:200,height:120}});
 const connection=floating.connect(wm),groups=adapter.createGroups(wm,connection);
 assert.equal(groups.define({id:'t',match:{field:'title',op:'startsWith',value:'Terminal'},link:{size:'width',gap:8}}).ok,true);
 assert.equal(connection.links.length,1);wm.close('c');groups.flush();assert.deepEqual(connection.links[0].members.map(m=>m.id),['a','b']);
 const snap=adapter.createSnap(wm,connection);assert.equal(snap.propose('a').ok,true);snap.dispose();groups.dispose();
 return 'groups, snap';
});
console.log(JSON.stringify({checks}));
