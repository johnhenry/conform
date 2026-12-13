import test from 'node:test';
import assert from 'node:assert/strict';
import {createModel,createLayout,createPalette,equal,atMost} from '../model/index.mjs';

for(const [factory,options,path] of [
 [createModel,{values:{n:60}},'n'],
 [createLayout,{bounds:{width:320,height:200},objects:{card:{x:20,y:20,width:60,height:60}}},'card.width'],
 [createPalette,{colors:{ink:{hue:60,lightness:.4,chroma:0}}},'ink.hue']
])test(factory.name+' lifecycle',()=>{
 const m=factory(options),x=m.variable(path),seen=[],all=[];
 const stop=m.subscribe(x,v=>seen.push(v)),observer=m.observe(v=>all.push(v));
 const {handle}=m.add(atMost(x,90,{name:'Ceiling'}));
 m.edit(x,110);
 assert.deepEqual(m.explain(x),{requested:110,accepted:90,limitedBy:['Ceiling']});
 const saved=m.snapshot;
 assert.equal(m.preview(a=>a.edit(x,70)).ok,true);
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
 assert.throws(()=>m.preview(async()=>{}));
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
