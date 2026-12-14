import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atLeast,distribute,share,checkSnapshot,migrateSnapshot,restoreSnapshot} from '../model/index.mjs';
import {createSnapshotTools,formats} from '../model/snapshots.mjs';
import {nonlinear} from '../model/nonlinear.mjs';

const layout=()=>{
 const l=createLayout({bounds:{width:600,height:400},objects:{a:{x:20,y:20,width:100,height:80},b:{x:200,y:20,width:100,height:80}}});
 const {a,b}=l.refs;
 l.add(share([a.width,b.width],{name:'Same width'}));
 const weak=l.add(equal(a.left,40,{strength:'weak',weight:3}));
 l.add(distribute([a.height,b.height],{total:200,min:50,ratio:[1,1]}));
 l.disable(weak.handle);
 return l;
};
const scalars=()=>{
 const m=createModel({values:{start:0,end:10,duration:10},bounds:{duration:{min:0,max:40}}});
 m.add(equal(m.refs.duration,m.refs.end.minus(m.refs.start),{name:'Span'}));
 return m;
};
const palette=()=>{
 const p=createPalette({colors:{brand:{lightness:.6,chroma:.08,hue:30},accent:{lightness:.6,chroma:.08,hue:210}}});
 p.add(equal(p.color('accent').hue,p.color('brand').hue.plus(180)));
 return p;
};
const models=[['layout',layout,createLayout],['scalars',scalars,createModel],['palette',palette,createPalette]];

for(const [kind,make,factory] of models)test(`${kind}: the current version is valid, idempotent and never mutates its input`,()=>{
 const snapshot=make().snapshot,frozen=JSON.stringify(snapshot);
 const checked=checkSnapshot(snapshot);
 assert.equal(checked.ok,true);
 assert.equal(checked.kind,kind);
 assert.equal(checked.needsMigration,undefined);
 const first=migrateSnapshot(snapshot);
 assert.equal(first.ok,true);
 assert.equal(first.migrated,false);
 assert.equal(first.from,first.to);
 assert.deepEqual(first.snapshot,snapshot);
 assert.notEqual(first.snapshot,snapshot);
 assert.notEqual(first.snapshot.rules,snapshot.rules);
 assert.deepEqual(migrateSnapshot(first.snapshot).snapshot,first.snapshot);
 assert.equal(JSON.stringify(snapshot),frozen);
 // JSON turns -0 into 0, so compare the serialized forms.
 assert.equal(JSON.stringify(factory.from(JSON.parse(JSON.stringify(first.snapshot))).snapshot),JSON.stringify(snapshot));
 first.snapshot.rules.length=0;
 assert.equal(JSON.stringify(snapshot),frozen);
});

test('IDs, disabled rules, strengths and weights survive a round trip through restoreSnapshot',()=>{
 const source=layout(),text=JSON.stringify(source.snapshot);
 const answer=restoreSnapshot(JSON.parse(text));
 assert.equal(answer.ok,true);
 assert.equal(answer.kind,'layout');
 assert.deepEqual(answer.model.snapshot,source.snapshot);
 const weak=answer.model.rules.find(r=>r.strength==='weak');
 assert.equal(weak.disabled,true);
 assert.equal(weak.weight,3);
 assert.deepEqual(answer.model.rules.map(r=>r.id),source.rules.map(r=>r.id));
 assert.equal(answer.model.rules[0].name,'Same width');
 assert.equal(answer.model.canUndo,false);
});

test('the nonlinear solver requirement is reported distinctly and kept',()=>{
 const m=createModel({values:{w:2,h:3,area:6},solver:nonlinear()});
 m.add(equal(m.refs.area,m.refs.w.times(m.refs.h)));
 const snapshot=JSON.parse(JSON.stringify(m.snapshot));
 const missing=checkSnapshot(snapshot);
 assert.equal(missing.ok,false);assert.equal(missing.reason,'missing-solver');assert.deepEqual(missing.requires,{solver:'nonlinear'});
 assert.equal(restoreSnapshot(snapshot).reason,'missing-solver');
 const ok=checkSnapshot(snapshot,{solver:nonlinear()});
 assert.equal(ok.ok,true);assert.deepEqual(ok.requires,{solver:'nonlinear'});
 assert.equal(migrateSnapshot(snapshot).requires.solver,'nonlinear');
 const restored=restoreSnapshot(snapshot,{solver:nonlinear()});
 assert.equal(restored.ok,true);assert.equal(restored.model.snapshot.solver,'nonlinear');
 assert.equal(checkSnapshot(scalars().snapshot,{solver:nonlinear()}).reason,'solver-mismatch');
 assert.equal(checkSnapshot(snapshot,{solver:{kind:'other'}}).reason,'solver-mismatch');
 // An expression tree without a recorded solver is malformed, not a missing solver.
 const stripped={...snapshot};delete stripped.solver;
 assert.equal(checkSnapshot(stripped).reason,'malformed');
});

test('future versions are refused, never downgraded, and distinct from malformed and unknown kinds',()=>{
 for(const [kind,make] of models){
  const future={...make().snapshot,version:99};
  const answer=migrateSnapshot(future);
  assert.equal(answer.ok,false,kind);assert.equal(answer.reason,'future-version');assert.equal(answer.version,99);assert.equal(answer.kind,kind);
  assert.equal(checkSnapshot(future).reason,'future-version');
  assert.equal(restoreSnapshot(future).reason,'future-version');
 }
 assert.equal(migrateSnapshot({...scalars().snapshot,version:0}).reason,'malformed');
 assert.equal(migrateSnapshot({...scalars().snapshot,version:1.5}).reason,'malformed');
 assert.equal(migrateSnapshot({...scalars().snapshot,kind:'timeline'}).reason,'unknown-kind');
 assert.equal(migrateSnapshot({version:1}).reason,'unknown-kind');
 const old={...layout().snapshot,version:1};
 assert.equal(migrateSnapshot(old).reason,'unsupported-version');
});

test('malformed input is rejected before restoration with the path of the first problem',()=>{
 for(const input of [null,undefined,3,'x',[],()=>{},new Date(),{version:2,nodes:'x'}]){
  const answer=migrateSnapshot(input);
  assert.equal(answer.ok,false,String(input));
  assert.ok(['malformed','unknown-kind'].includes(answer.reason));
 }
 const corrupt=(change,pattern)=>{
  const snapshot=layout().snapshot;change(snapshot);
  const answer=migrateSnapshot(snapshot);
  assert.equal(answer.ok,false);assert.equal(answer.reason,'malformed');assert.match(answer.path,pattern,answer.message);
  assert.equal(restoreSnapshot(snapshot).reason,'malformed');
 };
 corrupt(s=>{s.rules[1].id='rule-1';},/rules\[1\]\.id/);
 corrupt(s=>{s.rules[1].id=s.rules[0].id;},/rules\[1\]\.id/);
 corrupt(s=>{s.rules[2].strength='mandatory';},/rules\[2\]\.strength/);
 corrupt(s=>{s.rules[0].weight=-1;},/rules\[0\]\.weight/);
 corrupt(s=>{s.rules[0].expressions[0].terms['ghost.width']=1;},/terms\.ghost\.width/);
 corrupt(s=>{s.rules[2].ratio=[1];},/rules\[2\]\.ratio/);
 corrupt(s=>{s.nodes[1].width='100px';},/nodes\[1\]\.width/);
 corrupt(s=>{s.nodes.push({...s.nodes[0]});},/nodes\[2\]\.id/);
 corrupt(s=>{s.width=Infinity;},/width/);
 corrupt(s=>{s.extra=1;},/extra/);
 corrupt(s=>{s.rules[0].extra=1;},/extra/);
 corrupt(s=>{delete s.rules;},/rules/);
 const scalar=scalars().snapshot;scalar.bounds.ghost={min:0};
 assert.match(migrateSnapshot(scalar).path,/bounds\.ghost/);
 const colors=palette().snapshot;colors.values.brand.lightness=2;
 assert.match(migrateSnapshot(colors).path,/lightness/);
 const polluted=JSON.parse('{"version":1,"kind":"scalars","values":{"a":1},"bounds":{},"rules":[],"__proto__":{"polluted":true}}');
 assert.equal(migrateSnapshot(polluted).reason,'malformed');
 assert.equal({}.polluted,undefined);
 const getter=scalars().snapshot;Object.defineProperty(getter,'values',{get:()=>({a:1}),enumerable:true});
 assert.equal(migrateSnapshot(getter).reason,'malformed');
});

test('a snapshot that parses but cannot be solved reports restore-failed and leaves the live model alone',()=>{
 const live=layout(),before=JSON.stringify(live.snapshot);
 const infeasible=layout().snapshot;
 infeasible.rules.push({id:'r90',type:'equal',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.width':1}},{constant:900,terms:{}}]});
 assert.equal(checkSnapshot(infeasible).ok,true);
 const answer=restoreSnapshot(infeasible);
 assert.equal(answer.ok,false);assert.equal(answer.reason,'restore-failed');assert.equal(answer.kind,'layout');
 assert.throws(()=>createLayout.from(infeasible));
 assert.equal(JSON.stringify(live.snapshot),before);
 assert.equal(live.edit('a',{x:30}).ok,true);
 assert.equal(live.canUndo,true);
 // A failed restore through the throwing factory leaves the model that was already in use untouched.
 const snapshot=live.snapshot;
 assert.throws(()=>createLayout.from({...infeasible,version:3}));
 assert.deepEqual(live.snapshot,snapshot);
});

test('older supported versions migrate in order and are validated after migration',()=>{
 const calls=[];
 const tools=createSnapshotTools({
  scalars:{
   current:2,
   versions:{
    1:s=>{calls.push('validate-1');return {solver:null};},
    2:s=>{calls.push('validate-2');return {solver:null};}
   },
   migrations:{1:s=>{calls.push('step-1-2');return {...s,version:2};}}
  },
  layout:formats.layout,palette:formats.palette
 });
 const old={version:1,kind:'scalars',values:{a:1},bounds:{},rules:[]},copy=JSON.stringify(old);
 const answer=tools.migrate(old);
 assert.equal(answer.ok,true);assert.equal(answer.from,1);assert.equal(answer.to,2);assert.equal(answer.migrated,true);
 assert.deepEqual(calls,['validate-1','step-1-2','validate-2']);
 assert.equal(answer.snapshot.version,2);
 assert.equal(JSON.stringify(old),copy);
 const again=tools.migrate(answer.snapshot);
 assert.deepEqual(again.snapshot,answer.snapshot);assert.equal(again.migrated,false);
 // A migration that forgets to advance the version is a defect in the migration, reported as malformed output.
 const broken=createSnapshotTools({...formats,scalars:{current:2,versions:{1:()=>({solver:null}),2:()=>({solver:null})},migrations:{1:s=>s}}});
 assert.equal(broken.migrate(old).reason,'malformed');
 assert.equal(tools.check(old).ok,true);
});
