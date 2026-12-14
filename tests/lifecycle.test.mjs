import test from 'node:test';
import assert from 'node:assert/strict';
import {createModel,createLayout,createPalette,equal,atMost,atLeast,share} from '../model/index.mjs';

for(const [factory,options,path] of [
 [createModel,{values:{n:60}},'n'],
 [createLayout,{bounds:{width:320,height:200},objects:{card:{x:20,y:20,width:60,height:60}}},'card.width'],
 [createPalette,{colors:{ink:{hue:60,lightness:.4,chroma:0}}},'ink.hue']
])test(factory.name+' lifecycle',()=>{
 const m=factory(options),x=m.variable(path),seen=[],all=[];
 const stop=m.subscribe(x,v=>seen.push(v)),observer=m.observe(v=>all.push(v));
 const {handle}=m.add(atMost(x,90,{name:'Ceiling'}));
 m.edit(x,110);
 const why=m.explain(x);
 assert.deepEqual({requested:why.requested,accepted:why.accepted,limitedBy:why.limitedBy},{requested:110,accepted:90,limitedBy:['Ceiling']});
 assert.deepEqual(why.limits.filter(l=>l.kind==='rule'),[{kind:'rule',id:handle.ids[0],name:'Ceiling'}]);
 const saved=m.snapshot;
 assert.equal(m.simulate(a=>a.edit(x,70)).ok,true);
 assert.deepEqual(m.snapshot,saved);
 assert.equal(m.transaction(a=>{a.edit(x,80);a.add(equal(x,120));}).ok,false);
 assert.deepEqual(m.snapshot,saved);
 assert.throws(()=>m.transaction(a=>{a.edit(x,80);throw Error('oops');}));
 assert.deepEqual(m.snapshot,saved);
 assert.deepEqual(seen,[90]);
 m.transaction(a=>{a.disable(handle);a.edit(x,120);});
 assert.deepEqual(seen,[90,120]);
 const copy=factory.from(JSON.parse(JSON.stringify(m.snapshot)));
 assert.equal(copy.value(path),120);
 assert.equal(copy.canUndo,false);
 copy.enable(handle);assert.equal(copy.value(path),90);
 m.undo();assert.deepEqual(m.snapshot,saved);m.redo();
 stop();observer[Symbol.dispose]();
 assert.equal(all.length,4);
 const g=m.beginEdit(x);g.update(80);g[Symbol.dispose]();
 assert.equal(m.value(x),120);
 m.reset();assert.equal(m.value(x),60);assert.equal(all.length,4);
 m.add(equal(x,75,{strength:'weak'}));m.edit(x,85);
 assert.equal(m.clone().value(path),85);
 assert.throws(()=>factory.from({...saved,rules:[...saved.rules,...saved.rules]}));
});
test('failed transactions retain redo and never notify partial edits',()=>{
 const m=createModel({values:{x:1,y:2}});
 m.edit('x',3);m.undo();
 const answer=m.transaction(a=>{a.edit('y',5);a.edit('unknown',1);});
 assert.deepEqual(answer.values,{x:1,y:2});assert.ok(m.canRedo);
 assert.throws(()=>m.simulate(async()=>{}));
 assert.throws(()=>m.transaction(a=>a.beginEdit('x')));
 m.redo();assert.equal(m.values.x,3);
});

test('arithmetic composes in both directions with scalar factors only',()=>{
 const m=createModel({values:{c:0,f:32,offset:0}});
 const {c,f,offset}=m.refs;
 assert.ok(m.add(equal(f,c.times(9).dividedBy(5).plus(32)),equal(offset,f.minus(32))).ok);
 m.edit(f,212);assert.equal(m.values.c,100);assert.ok(Math.abs(m.values.offset-180)<1e-6);
 m.edit(c,-40);assert.ok(Math.abs(m.values.f+40)<1e-6);
 assert.throws(()=>c.times(f));assert.throws(()=>c.dividedBy(f));assert.throws(()=>c.dividedBy(0));
});

const kinds=[
 ['scalar',()=>createModel({values:{a:10,b:20}}),'a','b'],
 ['layout',()=>createLayout({bounds:{width:400,height:300},objects:{a:{x:20,y:20,width:60,height:60},b:{x:120,y:20,width:60,height:60}}}),'a.width','b.width'],
 ['palette',()=>createPalette({colors:{a:{hue:10,lightness:.5,chroma:.05},b:{hue:20,lightness:.5,chroma:.05}}}),'a.hue','b.hue']
];
test('preview is not part of the public API',()=>{
 for(const [,make] of kinds)assert.equal('preview' in make(),false);
});
for(const [kind,make,pa,pb] of kinds){
 test(`${kind}: simulate and transaction run the same callback with the same candidate`,()=>{
  const body=m=>{m.edit(m.variable(pa),30);return m.value(pa);};
  const a=make(),b=make();
  const simulated=a.simulate(body),committed=b.transaction(body);
  assert.deepEqual(simulated,committed);
  assert.deepEqual(a.values,make().values);
  assert.notDeepEqual(b.values,make().values);
 });
 test(`${kind}: simulate reports the failure a transaction would report`,()=>{
  const body=m=>{m.edit(m.variable(pa),30);m.add(equal(m.variable(pa),1),equal(m.variable(pa),2));};
  const a=make(),b=make();
  const simulated=a.simulate(body),committed=b.transaction(body);
  assert.equal(simulated.ok,false);
  assert.deepEqual(simulated,committed);
 });
 test(`${kind}: simulate never commits values, rules, handles, history, diagnostics or notifications`,()=>{
  const m=make(),x=m.variable(pa),y=m.variable(pb),seen=[],whole=[];
  const {handle}=m.add(atMost(x,50,{name:'Cap'}));
  m.edit(x,90);
  const stop=m.subscribe(x,v=>seen.push(v)),watch=m.observe(v=>whole.push(v));
  const snapshot=m.snapshot,explained=m.explain(x),values=m.values;
  const flags=()=>[m.canUndo,m.canRedo,m.undoLabel,m.redoLabel,m.canReset];
  const history=flags();
  const bodies=[
   a=>{a.edit(x,20);a.add(equal(x,y));a.disable(handle);return 'ok';},
   a=>{a.edit(x,20);a.add(equal(x,1),equal(x,2));},
   a=>{a.edit(x,20);a.add(share([x,y]));throw new Error('boom');},
   a=>{a.edit(x,20);a.remove(handle);a.clear();}
  ];
  for(const body of bodies){
   try{m.simulate(body);}catch(error){assert.equal(error.message,'boom');}
   assert.deepEqual(m.snapshot,snapshot);assert.deepEqual(m.values,values);
   assert.deepEqual(flags(),history);
   assert.deepEqual(m.explain(x),explained);
   assert.equal(m.has(handle),true);
  }
  assert.deepEqual(seen,[]);assert.deepEqual(whole,[]);
  stop();watch[Symbol.dispose]();
 });
 test(`${kind}: a handle from a rolled-back callback stays invalid forever`,()=>{
  const m=make(),x=m.variable(pa),y=m.variable(pb);
  const {handle:keep}=m.add(atMost(x,50,{name:'Cap'}));
  let stale;
  m.simulate(a=>{stale=a.add(atLeast(y,50)).handle;});
  let failed;
  m.transaction(a=>{failed=a.add(atLeast(y,50)).handle;a.add(equal(x,1),equal(x,2));});
  for(const h of [stale,failed]){
   assert.ok(h);
   const later=[m.add(atLeast(y,40)).handle,m.add(atLeast(y,41)).handle];
   assert.equal(m.has(h),false);
   const rules=m.rules.length,snapshot=m.snapshot;
   assert.equal(m.remove(h).ok,false);assert.deepEqual(m.snapshot,snapshot);assert.equal(m.rules.length,rules);
   for(const other of [keep,...later])assert.equal(m.has(other),true);
   assert.ok(later.every(l=>l.ids.every(id=>!h.ids.includes(id))));
  }
 });
 for(const [label,run] of [['simulate',(m,fn)=>m.simulate(fn)],['transaction',(m,fn)=>m.transaction(fn)]])test(`${kind}: ${label} invalidates the model handed to the callback once it returns`,async()=>{
  const m=make(),x=m.variable(pa),before=m.snapshot;
  let late,deferred;
  assert.throws(()=>run(m,a=>{late=a;return Promise.resolve().then(()=>a.edit(x,33)).catch(error=>{deferred=error;});}),/synchronous/);
  await new Promise(r=>setTimeout(r,5));
  assert.ok(deferred instanceof TypeError);
  assert.deepEqual(m.snapshot,before);
  assert.throws(()=>late.edit(x,33),/after .* returned|no longer/);
  assert.throws(()=>late.values,TypeError);
  assert.deepEqual(m.snapshot,before);
  // A synchronous callback that leaks its argument cannot use it later either.
  let leaked;run(m,a=>{leaked=a;});
  assert.throws(()=>leaked.add(atLeast(x,0)),TypeError);assert.deepEqual(m.snapshot,before);
  // The real model still works.
  assert.ok(m.edit(x,m.value(x)).ok);
 });
 test(`${kind}: simulate rejects nested, asynchronous and re-entrant callbacks`,()=>{
  const m=make(),x=m.variable(pa),before=m.snapshot;
  assert.throws(()=>m.simulate(a=>a.simulate(()=>1)),/non-nested/);
  assert.throws(()=>m.simulate(a=>a.transaction(()=>1)),/non-nested/);
  assert.throws(()=>m.transaction(a=>a.simulate(()=>1)),/non-nested/);
  assert.throws(()=>m.simulate(async a=>{a.edit(x,30);}),/synchronous/);
  assert.throws(()=>m.simulate(a=>{a.edit(x,30);return Promise.resolve();}),/synchronous/);
  assert.throws(()=>m.simulate(a=>a.undo()),/History/);
  assert.throws(()=>m.simulate(a=>a.beginEdit(pa)),/separate commit/);
  assert.throws(()=>m.simulate(),/synchronous/);
  assert.deepEqual(m.snapshot,before);
  // A listener cannot start a simulation while notifying.
  let blocked;m.subscribe(x,()=>{try{m.simulate(()=>1);}catch(error){blocked=error;}});
  m.edit(x,40);assert.match(blocked?.message,/notification/);
 });
}
