// Regression tests for the review of the diagnostics, anchors, diff and migration work.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atLeast,distribute,checkSnapshot,migrateSnapshot,restoreSnapshot,diffSnapshots} from '../model/index.mjs';

const mk=()=>createLayout({bounds:{width:600,height:400},objects:{a:{x:100,y:100,width:100,height:80},b:{x:300,y:16,width:100,height:80}}});
const noisy=()=>{
 const l=createLayout({bounds:{width:10000,height:10000},objects:{a:{x:16,y:16,width:100,height:80},b:{x:200,y:16,width:100,height:80},c:{x:400,y:16,width:100,height:80}}});
 l.add(distribute([l.refs.a.width,l.refs.b.width,l.refs.c.width],{total:l.container.width.minus(100),ratio:[1,2,3]}),equal(l.refs.b.y,l.refs.a.bottom.times(1.1)));
 return l;
};
const lcg=seed=>()=>(seed=(seed*1664525+1013904223)>>>0)/2**32;

test('a no-op within solver tolerance leaves history, redo and subscribers alone',()=>{
 const l=noisy(),random=lcg(7);let unchanged=0;
 for(let i=0;i<60;i++){
  l.edit('a',{x:100+random()*500,y:random()*300});l.clearHistory();
  let notified=0;const stop=l.subscribe(()=>notified++);
  const answer=l.edit('a',{x:l.values.a.x});stop();
  if(answer.outcome!=='unchanged')continue;
  unchanged++;
  assert.equal(l.canUndo,false,`trial ${i}`);assert.equal(notified,0,`trial ${i}`);
 }
 assert.ok(unchanged>10);
 // The redo stack survives a no-op.
 l.edit('a',{x:300});l.undo();assert.equal(l.canRedo,true);
 for(let i=0;i<50;i++)l.edit('a',{x:l.values.a.x});
 assert.equal(l.canRedo,true);
});

test('a no-op transaction and gesture commit add no history step and no notification',()=>{
 const l=noisy();l.edit('a',{x:250,y:90});l.clearHistory();
 let notified=0;l.subscribe(()=>notified++);
 for(let i=0;i<40;i++){
  const t=l.transaction(m=>m.edit('a',{x:m.values.a.x}));
  const g=l.beginEdit('a');g.update({x:l.values.a.x});const c=g.commit();
  if(t.outcome==='unchanged'&&c.outcome==='unchanged'){assert.equal(l.canUndo,false);assert.equal(notified,0);}
 }
 assert.equal(l.canUndo,false);assert.equal(notified,0);
});

test('palettes may name a color container; check, restore and diff accept it',()=>{
 const p=createPalette({colors:{container:{lightness:.6,chroma:.05,hue:30},other:{lightness:.5,chroma:.05,hue:90}}});
 assert.equal(checkSnapshot(p.snapshot).ok,true);
 const restored=restoreSnapshot(p.snapshot);assert.equal(restored.ok,true);assert.equal(restored.model.values.container.hue,30);
 assert.equal(diffSnapshots(p.snapshot,p.snapshot).ok,true);
 // Layouts still reserve it.
 const l=mk();const bad=JSON.parse(JSON.stringify(l.snapshot));bad.nodes[0].id='container';
 assert.equal(checkSnapshot(bad).reason,'malformed');
});

test('explainConflict describes the latest rejected mutation or nothing',()=>{
 const l=mk();
 assert.equal(l.add(atLeast(l.refs.a.width,700,{name:'Wide'})).ok,false);
 assert.ok(l.explainConflict());
 l.undo();assert.equal(l.explainConflict(),null);
 // A rejected transaction supersedes the earlier rejection: the stale explanation is gone, and diagnose explains the new one.
 assert.equal(l.add(atLeast(l.refs.a.width,700,{name:'Wide'})).ok,false);
 assert.ok(l.explainConflict());
 const failed=l.transaction(m=>{m.add(atLeast(m.refs.b.width,800,{name:'Wider'}));},{diagnose:true});
 assert.equal(failed.ok,false);assert.deepEqual(failed.conflict.rules.map(r=>r.name),['Wider']);
 assert.equal(l.explainConflict(),null);
 // A successful mutation, redo and reset clear it.
 assert.equal(l.add(atLeast(l.refs.a.width,300)).ok,true);assert.equal(l.explainConflict(),null);
 assert.equal(l.add(atLeast(l.refs.a.width,700)).ok,false);assert.ok(l.explainConflict());
 l.redo();assert.equal(l.explainConflict(),null);
 assert.equal(l.add(atLeast(l.refs.a.width,700)).ok,false);l.reset();assert.equal(l.explainConflict(),null);
 // A simulation never changes what the last real mutation reported.
 assert.equal(l.add(atLeast(l.refs.a.width,700)).ok,false);
 const before=JSON.stringify(l.explainConflict());
 l.simulate(m=>m.add(atLeast(m.refs.b.width,800)));
 assert.equal(JSON.stringify(l.explainConflict()),before);
});

test('axis locks the other axis: off-axis keys are dropped and reported',()=>{
 const l=mk();
 const x=l.edit('a',{x:150,y:150,height:10},{axis:'x'});
 assert.equal(x.ok,true);assert.equal(l.values.a.x,150);assert.equal(l.values.a.y,100);assert.equal(l.values.a.height,80);
 assert.deepEqual(x.ignored,[{path:'a.y',requested:150},{path:'a.height',requested:10}]);
 const y=mk().edit('a',{x:150,y:150,width:10},{axis:'y'});
 assert.deepEqual(y.ignored,[{path:'a.x',requested:150},{path:'a.width',requested:10}]);
 const only=mk();const nothing=only.edit('a',{y:150},{axis:'x'});
 assert.equal(nothing.ok,true);assert.equal(nothing.outcome,'unchanged');assert.equal(only.values.a.y,100);assert.equal(only.canUndo,false);
 assert.deepEqual(nothing.ignored,[{path:'a.y',requested:150}]);
 const numeric=mk();const edge=numeric.edit(numeric.refs.a.bottom,300,{axis:'x'});
 assert.equal(edge.outcome,'unchanged');assert.equal(numeric.values.a.height,80);assert.deepEqual(edge.ignored,[{path:'a.bottom',requested:300}]);
 const gesture=mk();const g=gesture.beginEdit('a',{axis:'x'});const u=g.update({x:200,y:300});g.commit();
 assert.equal(gesture.values.a.y,100);assert.equal(u.ignored.length,1);
 const free=mk().edit('a',{x:150,y:150});assert.equal('ignored' in free,false);
});

test('layout snapshots carry kind and a future layout is a future version, not an unknown kind',()=>{
 const l=mk();assert.equal(l.snapshot.kind,'layout');
 assert.equal(checkSnapshot(l.snapshot).kind,'layout');
 assert.equal(restoreSnapshot(l.snapshot).ok,true);
 assert.equal(createLayout.from(l.snapshot).snapshot.kind,'layout');
 // Snapshots saved before `kind` existed still load.
 const legacy=JSON.parse(JSON.stringify(l.snapshot));delete legacy.kind;
 assert.equal(checkSnapshot(legacy).ok,true);assert.equal(restoreSnapshot(legacy).model.snapshot.kind,'layout');
 assert.equal(checkSnapshot({kind:'layout',version:3}).reason,'future-version');
 assert.equal(checkSnapshot({version:3,nodes:'x'}).reason,'future-version');
 assert.equal(checkSnapshot({kind:'layout',version:3,anything:[1]}).kind,'layout');
 assert.equal(checkSnapshot({kind:'timeline',version:3}).reason,'unknown-kind');
 assert.equal(checkSnapshot({version:3}).reason,'unknown-kind');
});

test('untrusted input is bounded before it is copied',()=>{
 const big={version:2,kind:'layout',width:600,height:400,inset:16,minSize:48,nodes:Array.from({length:1e6},()=>({id:'a',x:1,y:1,width:50,height:50})),rules:[]};
 let started=performance.now();const answer=checkSnapshot(big);
 assert.equal(answer.reason,'malformed');assert.ok(performance.now()-started<1500,'rejected quickly');
 const wide={kind:'scalars',version:1,values:{a:1},bounds:{},rules:[]};for(let i=0;i<2e5;i++)wide['k'+i]=1;
 started=performance.now();assert.equal(checkSnapshot(wide).reason,'malformed');assert.ok(performance.now()-started<1500);
 const bushy={kind:'scalars',version:1,values:{a:1},bounds:{},rules:Array.from({length:300},()=>({id:'r1',pad:new Array(1000).fill(1)}))};
 started=performance.now();assert.equal(checkSnapshot(bushy).reason,'malformed');assert.ok(performance.now()-started<1500);
 // The legitimate maximum still passes.
 const l=createLayout({bounds:{width:2000,height:2000},objects:Object.fromEntries(Array.from({length:16},(_,i)=>['o'+i,{x:16+i*60,y:16,width:50,height:50}]))});
 assert.equal(checkSnapshot(l.snapshot).ok,true);
});

test('detach rejects sparse arrays with extra properties and never runs getters',()=>{
 const base=()=>JSON.parse(JSON.stringify(createModel({values:{a:1}}).snapshot));
 const sparse=base();sparse.rules=new Array(2);sparse.rules.extra=1;sparse.rules.other=2;
 assert.equal(checkSnapshot(sparse).reason,'malformed');
 const holes=base();holes.rules=[,];holes.rules.length=1;
 assert.equal(checkSnapshot(holes).reason,'malformed');
 let ran=0;const getter=base();const list=[1];Object.defineProperty(list,0,{get(){ran++;return 1;},enumerable:true});getter.rules=list;
 assert.equal(checkSnapshot(getter).reason,'malformed');assert.equal(ran,0);
});

test('the snapshot functions do not throw on hostile arguments',()=>{
 const l=mk();
 for(const options of [null,undefined,5,'x',[]]){
  assert.doesNotThrow(()=>checkSnapshot(l.snapshot,options),String(options));
  assert.doesNotThrow(()=>restoreSnapshot(l.snapshot,options),String(options));
  assert.doesNotThrow(()=>diffSnapshots(l.snapshot,l.snapshot,options),String(options));
 }
 assert.equal(checkSnapshot(l.snapshot,null).ok,true);
 assert.equal(restoreSnapshot(l.snapshot,null).ok,true);
 const trap=new Proxy({},{ownKeys(){throw new Error('boom');},getPrototypeOf(){throw new Error('boom');}});
 for(const hostile of [trap,new Proxy([],{get(){throw new Error('boom');}}),(()=>{const r=Proxy.revocable({},{});r.revoke();return r.proxy;})(),{get version(){throw new Error('boom');}}]){
  for(const call of [()=>checkSnapshot(hostile),()=>migrateSnapshot(hostile),()=>restoreSnapshot(hostile),()=>diffSnapshots(hostile,hostile),()=>diffSnapshots(l.snapshot,hostile)]){
   let answer;assert.doesNotThrow(()=>{answer=call();});assert.equal(answer.ok,false);assert.equal(answer.reason,'malformed');
  }
 }
 assert.throws(()=>diffSnapshots(l.snapshot,l.snapshot,{tolerance:-1}),TypeError);
});

test('failures expose reason, optional detail and message, and no code field',()=>{
 const l=mk();
 const rejected=l.add(atLeast(l.refs.a.width,700));
 assert.equal(rejected.reason,'infeasible');assert.equal(rejected.category,'conflict');assert.equal('code' in rejected,false);
 assert.equal(typeof rejected.message,'string');
 const invalid=l.edit('nope',{x:1});
 assert.equal(invalid.reason,'unknown-target');assert.equal(invalid.category,'missing');assert.equal('code' in invalid,false);
 const snap=checkSnapshot({kind:'scalars',version:99});
 assert.equal(snap.reason,'future-version');assert.equal('code' in snap,false);assert.equal(typeof snap.message,'string');
 for(const answer of [migrateSnapshot(null),restoreSnapshot(null),diffSnapshots(null,null)])assert.equal(answer.reason,'malformed');
 assert.equal('code' in l.transaction(m=>m.edit('nope',{x:1})),false);
});

test('a transaction is adjusted by its final word on each path',()=>{
 const l=mk();
 const clamped=l.transaction(m=>{m.edit('a',{x:-100});m.edit('a',{x:50});},{context:true});
 assert.equal(clamped.outcome,'applied');assert.deepEqual(clamped.change.context.adjusted,[]);
 assert.equal(clamped.edits.length,2);
 const reversed=mk().transaction(m=>{m.edit('a',{x:50});m.edit('a',{x:-100});},{context:true});
 assert.equal(reversed.outcome,'adjusted');assert.deepEqual(reversed.change.context.adjusted,['a.x']);
});

test('palette and scalar models reject an intent argument and name unknown colors',()=>{
 const p=createPalette({colors:{brand:{lightness:.6,chroma:.05,hue:30}}});
 const unknown=p.edit('nope',{hue:3});
 assert.equal(unknown.reason,'unknown-target');assert.equal(unknown.category,'missing');
 const m=createModel({values:{a:1}});
 assert.equal(m.edit('a',3,{preserve:'left'}).reason,'invalid-input');
 assert.equal(p.edit('brand',{hue:3},{preserve:'left'}).reason,'invalid-input');
 assert.throws(()=>m.beginEdit('a',{preserve:'left'}),TypeError);
 const g=m.beginEdit('a');assert.equal(g.update(4,{aspect:true}).reason,'invalid-input');g.cancel();
 assert.equal(m.edit('a',3).ok,true);
});

test('category is the shared closed set and every reason maps to exactly one',()=>{
 const set=['invalid','missing','conflict','failed'];
 const expected={'invalid-input':'invalid','unknown-target':'missing','foreign-reference':'missing','unknown-rule':'missing','limit-exceeded':'conflict','infeasible':'conflict','domain':'conflict','unresolved':'failed',
  malformed:'invalid','unknown-kind':'invalid','unsupported-version':'invalid','future-version':'invalid','missing-solver':'missing','solver-mismatch':'invalid','restore-failed':'failed','incompatible-kind':'invalid'};
 const l=mk(),p=createPalette({colors:{brand:{lightness:.6,chroma:.05,hue:30}}});
 const samples=[l.edit('a',{width:'wide'}),l.edit('ghost',{x:1}),l.remove('r99'),l.add(atLeast(l.refs.a.width,700)),p.edit('brand',{chroma:.4}),
  checkSnapshot(null),checkSnapshot({version:3,kind:'layout'}),checkSnapshot({kind:'timeline'}),checkSnapshot({kind:'scalars',version:0}),
  checkSnapshot({kind:'scalars',version:1,solver:'nonlinear',values:{a:1},bounds:{},rules:[]}),restoreSnapshot({...l.snapshot,rules:[{id:'r1',type:'equal',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.width':1}},{constant:900,terms:{}}]}]}),
  diffSnapshots(l.snapshot,p.snapshot)];
 const seen=new Set();
 for(const answer of samples){assert.equal(answer.ok,false);assert.ok(set.includes(answer.category),answer.reason);assert.equal(answer.category,expected[answer.reason],answer.reason);seen.add(answer.reason);}
 assert.ok(seen.size>=10,[...seen].join());
});
