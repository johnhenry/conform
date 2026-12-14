import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atLeast,atMost,share,distribute} from '../model/index.mjs';
import {nonlinear} from '../model/nonlinear.mjs';

const stage=()=>createLayout({bounds:{width:600,height:400},objects:{a:{x:20,y:20,width:100,height:80},b:{x:200,y:20,width:100,height:80}}});
const objectsOf=count=>Object.fromEntries(Array.from({length:count},(_,i)=>[`o${i}`,{x:16,y:16,width:48,height:48}]));

test('edits report applied, adjusted and unchanged with requested and accepted values',()=>{
 const l=stage();
 const applied=l.edit('a',{width:120});
 assert.equal(applied.ok,true);assert.equal(applied.outcome,'applied');
 assert.deepEqual(applied.edits,[{path:'a.width',requested:120,accepted:120}]);
 const noop=l.edit('a',{width:120});
 assert.equal(noop.outcome,'unchanged');assert.equal(noop.edits[0].accepted,120);
 assert.equal(l.canUndo,true);
 const before=l.snapshot;
 l.add(atMost(l.refs.a.width,150,{name:'Cap'}));
 const limited=l.edit('a',{width:400});
 assert.equal(limited.ok,true);assert.equal(limited.outcome,'adjusted');
 assert.equal(limited.edits[0].requested,400);assert.ok(Math.abs(limited.edits[0].accepted-150)<1e-6);
 assert.ok(Math.abs(limited.values.a.width-150)<1e-6);
 // A request stopped at a limit that equals the current value is still adjusted, not unchanged.
 const stuck=l.edit('a',{width:500});
 assert.equal(stuck.outcome,'adjusted');
 assert.notDeepEqual(l.snapshot,before);
});

test('derived edges and several targets are labelled by path',()=>{
 const l=stage();
 const edge=l.edit(l.refs.a.right,300);
 assert.deepEqual(edge.edits.map(e=>e.path),['a.right']);
 const mixed=l.edit('b',{x:260,y:30});
 assert.deepEqual(mixed.edits.map(e=>e.path),['b.x','b.y']);
 assert.equal(l.edit('a.centerX',200).edits[0].path,'a.centerX');
 const canvas=l.edit(l.container.width,700);
 assert.equal(canvas.outcome,'adjusted');assert.equal(canvas.edits[0].path,'container.width');
});

test('other mutations report applied or unchanged, and rejected results carry stable codes',()=>{
 const l=stage();
 const added=l.add(share([l.refs.a.width,l.refs.b.width]));
 assert.equal(added.outcome,'applied');assert.deepEqual(added.edits,[]);
 assert.equal(l.undo().outcome,'applied');assert.equal(l.undo().outcome,'unchanged');
 assert.equal(l.redo().outcome,'applied');assert.equal(l.redo().outcome,'unchanged');
 assert.equal(l.clear().outcome,'applied');assert.equal(l.clear().outcome,'unchanged');
 assert.equal(l.reset().outcome,'unchanged');
 l.edit('a',{width:130});
 assert.equal(l.reset().outcome,'applied');
 const codes=[
  [l.edit('a',{width:'wide'}),'invalid-input','invalid'],
  [l.edit('a',{}),'invalid-input','invalid'],
  [l.edit('ghost',{x:1}),'unknown-target','missing'],
  [l.edit('a.nothing',1),'invalid-input','invalid'],
  [l.remove('r99'),'unknown-rule','missing'],
  [l.toggle('r99'),'unknown-rule','missing'],
  [l.resize({width:-1}),'invalid-input','invalid'],
  [l.add(equal(stage().refs.a.width,100)),'foreign-reference','missing'],
  [l.add(equal(l.refs.a.width,100),equal(l.refs.a.width,200)),'infeasible','conflict']
 ];
 for(const [answer,code,reason] of codes){
  assert.equal(answer.ok,false);assert.equal(answer.outcome,'rejected');
  assert.equal(answer.reason,code,answer.message);assert.equal(answer.category,reason);
  assert.equal(typeof answer.message,'string');assert.ok(answer.values);
 }
 const many=createLayout({bounds:{width:2000,height:2000},objects:objectsOf(16)});
 const over=many.addObject('extra',{x:16,y:16,width:48,height:48});
 assert.equal(over.reason,'limit-exceeded');
 const rules=Array.from({length:65},(_,i)=>atLeast(many.refs.o0.width,48+i*.001));
 assert.equal(many.add(rules).reason,'limit-exceeded');
});

test('scalar and palette results use the same contract, including domain and unresolved failures',()=>{
 const m=createModel({values:{x:10,y:20}});
 const edit=m.edit('x',12);
 assert.equal(edit.outcome,'applied');assert.deepEqual(edit.edits,[{path:'x',requested:12,accepted:12}]);
 m.add(atMost(m.refs.x,15));
 const capped=m.edit('x',30);
 assert.equal(capped.outcome,'adjusted');assert.deepEqual(capped.edits,[{path:'x',requested:30,accepted:15}]);
 assert.equal(m.edit('x',15).outcome,'unchanged');
 assert.equal(m.edit('nope',1).reason,'unknown-target');
 assert.equal(m.edit('x',Infinity).reason,'invalid-input');
 const conflict=m.add(atLeast(m.refs.x,20));
 assert.equal(conflict.reason,'infeasible');assert.equal(conflict.category,'conflict');
 const p=createPalette({colors:{ink:{lightness:.6,chroma:.05,hue:30}}});
 const gamut=p.edit('ink',{chroma:.9});
 assert.equal(gamut.ok,false);assert.equal(gamut.reason,'domain');assert.equal(gamut.category,'conflict');assert.equal(gamut.outcome,'rejected');
 const hue=p.edit('ink.hue',90);
 assert.equal(hue.outcome,'applied');assert.equal(hue.edits[0].path,'ink.hue');
 const n=createModel({values:{x:-2,y:4},solver:nonlinear()});
 n.add(equal(n.refs.y,n.refs.x.squared()));
 const bad=n.edit('y',-9);
 assert.ok(['domain','unresolved'].includes(bad.reason));assert.equal(bad.category,bad.reason==='domain'?'conflict':'failed');
});

test('simulate and transaction report one outcome and the same codes',()=>{
 const l=stage();
 l.add(atMost(l.refs.a.width,150));
 const plan={
  applied:m=>m.edit('a',{width:130}),
  adjusted:m=>m.edit('a',{width:400}),
  unchanged:m=>m.edit('a',{width:m.values.a.width}),
  mixed:m=>{m.edit('b',{x:230});m.edit('a',{width:999});},
  noop:()=>{}
 };
 for(const [name,fn] of Object.entries(plan)){
  const sim=l.simulate(fn);
  assert.equal(sim.ok,true,name);
  const twin=stage();twin.add(atMost(twin.refs.a.width,150));
  const done=twin.transaction(fn);
  assert.equal(done.outcome,sim.outcome,name);
  assert.deepEqual(done.edits,sim.edits,name);
 }
 assert.equal(l.simulate(plan.applied).outcome,'applied');
 assert.equal(l.simulate(plan.adjusted).outcome,'adjusted');
 assert.equal(l.simulate(plan.mixed).outcome,'adjusted');
 assert.equal(l.simulate(plan.noop).outcome,'unchanged');
 assert.equal(l.simulate(plan.mixed).edits.length,2);
 const before=l.snapshot;
 const failing=m=>{m.edit('a',{x:30});m.add(equal(m.refs.a.width,200));m.edit('b',{x:240});};
 for(const answer of [l.simulate(failing),l.transaction(failing)]){
  assert.equal(answer.ok,false);assert.equal(answer.outcome,'rejected');assert.equal(answer.reason,'infeasible');assert.equal(answer.category,'conflict');
 }
 assert.deepEqual(l.snapshot,before);
 const typo=m=>m.edit('ghost',{x:1});
 assert.equal(l.simulate(typo).reason,'unknown-target');assert.equal(l.transaction(typo).reason,'unknown-target');
 assert.throws(()=>l.simulate(()=>{throw new RangeError('boom');}),RangeError);
 assert.throws(()=>l.simulate(()=>{},{context:'yes'}),TypeError);
 assert.throws(()=>l.simulate(()=>{},{extra:1}),TypeError);
});

test('gestures report outcomes on update, commit and cancel',()=>{
 const l=stage();
 l.add(atMost(l.refs.a.width,150));
 const g=l.beginEdit('a');
 const first=g.update({width:140});
 assert.equal(first.outcome,'applied');assert.deepEqual(first.edits,[{path:'a.width',requested:140,accepted:140}]);
 assert.equal(g.update({width:300}).outcome,'adjusted');
 assert.equal(g.commit().outcome,'applied');
 const idle=l.beginEdit('b');idle.update({x:200});
 assert.equal(idle.commit().outcome,'unchanged');
 const dropped=l.beginEdit('b');dropped.update({x:260});
 assert.equal(dropped.cancel().outcome,'unchanged');
 const rejected=l.beginEdit('a').update({width:'x'});
 assert.equal(rejected.outcome,'rejected');assert.equal(rejected.reason,'invalid-input');
});

const crowded=()=>{
 const l=createLayout({bounds:{width:600,height:400},objects:{a:{x:16,y:16,width:100,height:80},b:{x:200,y:16,width:100,height:80}}});
 const {a,b}=l.refs;
 const gap=l.add(equal(b.left,a.right.plus(8),{name:'Gap'}));
 const shared=l.add(share([a.width,b.width],{name:'Shared width'}));
 const redundant=l.add(atLeast(a.width,100,{name:'Redundant minimum'}));
 const soft=l.add(equal(a.height,60,{strength:'weak',name:'Soft height'}));
 return {l,a,b,gap,shared,redundant,soft};
};

test('a conflict names the minimal required rules, the limits and recovers after removing one rule',()=>{
 const {l,a,gap}=crowded();
 const before=l.snapshot,history=l.canUndo;
 assert.equal(l.explainConflict(),null);
 const bad=l.add(atLeast(a.width,300,{name:'A minimum'}));
 assert.equal(bad.reason,'infeasible');assert.ok(bad.draft);
 const why=l.explainConflict();
 assert.equal(why.kind,'infeasible');assert.equal(why.minimal,true);
 assert.deepEqual(why.rules.map(r=>r.name),['Gap','Shared width','A minimum']);
 assert.deepEqual(why.rules.map(r=>r.id),['r1','r2','r5']);
 assert.ok(why.rules.every(r=>r.strength==='required'&&typeof r.type==='string'));
 assert.ok(!why.rules.some(r=>['Redundant minimum','Soft height'].includes(r.name)));
 assert.deepEqual(why.bounds,[{kind:'container',width:600,height:400}]);
 assert.deepEqual(why.edits,[]);
 assert.deepEqual(l.snapshot,before);assert.equal(l.canUndo,history);
 // Recovery: drop one implicated rule and the same request is accepted.
 assert.equal(l.remove(gap.handle).ok,true);
 assert.equal(l.add(atLeast(a.width,300,{name:'A minimum'})).ok,true);
 assert.equal(l.explainConflict(),null);
});

test('diagnosis is opt-in on simulate and transaction and leaves state, history and diagnostics intact',()=>{
 const {l,a}=crowded();
 const request=m=>{m.edit('b',{x:300});m.add(atLeast(m.refs.a.width,300,{name:'A minimum'}));};
 const plain=l.simulate(request);
 assert.equal(plain.ok,false);assert.equal('conflict' in plain,false);
 const before=JSON.stringify(l.snapshot);
 const diagnosed=l.simulate(request,{diagnose:true});
 assert.equal(diagnosed.reason,'infeasible');
 assert.deepEqual(diagnosed.conflict.rules.map(r=>r.name),['Gap','Shared width','A minimum']);
 assert.deepEqual(diagnosed.conflict.edits,[{path:'b.x',requested:300}]);
 const committed=l.transaction(request,{diagnose:true});
 assert.equal(committed.ok,false);assert.equal(committed.conflict.rules.length,3);
 assert.equal(JSON.stringify(l.snapshot),before);
 assert.equal(l.explainConflict(),null);
 // A feasible request never gets an explanation, and malformed input is not a conflict.
 assert.equal('conflict' in l.simulate(m=>m.edit('a',{width:110}),{diagnose:true}),false);
 const malformed=l.simulate(m=>m.edit('ghost',{x:1}),{diagnose:true});
 assert.equal(malformed.reason,'unknown-target');assert.equal('conflict' in malformed,false);
 assert.ok(a);
});

test('contradicting rules need no built-in limit; scalar bounds are named when they are implicated',()=>{
 const m=createModel({values:{x:5,y:5},bounds:{x:{min:0,max:10}}});
 const first=m.add(equal(m.refs.x,3,{name:'Pin low'}));
 assert.equal(first.ok,true);
 const clash=m.add(equal(m.refs.x,4,{name:'Pin high'}));
 assert.equal(clash.reason,'infeasible');
 const why=m.explainConflict();
 assert.deepEqual(why.rules.map(r=>r.name),['Pin low','Pin high']);
 assert.deepEqual(why.bounds,[]);
 const over=m.add(equal(m.refs.y,5),equal(m.refs.x,30,{name:'Too far'}));
 assert.equal(over.ok,false);
 const bounded=m.explainConflict();
 assert.ok(bounded.rules.some(r=>r.name==='Too far'));
 assert.deepEqual(bounded.bounds,[{kind:'bound',path:'x',min:0,max:10}]);
});

test('a feasible edit stopped at a limit is explained by explain(), not by a conflict',()=>{
 const m=createModel({values:{x:5},bounds:{x:{min:0,max:10}}});
 const edit=m.edit('x',50);
 assert.equal(edit.ok,true);assert.equal(edit.outcome,'adjusted');
 assert.equal(m.explainConflict(),null);
 const why=m.explain('x');
 assert.deepEqual(why.limits,[{kind:'bound',path:'x',min:0,max:10}]);
 const l=stage();
 l.edit('a',{x:-500});
 assert.deepEqual(l.explain('a.x').limits.map(x=>x.kind),['inset']);
});
