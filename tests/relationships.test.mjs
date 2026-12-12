import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,rightOf,alignTop,alignLeft,equalWidth,equalHeight,pinX,shareWidth} from '../investigations/retired-api/relationships/index.mjs';
const make=()=>createLayout({bounds:{width:760,height:420},objects:{photo:{x:32,y:60,width:140,height:90},caption:{x:196,y:60,width:140,height:90}}});
test('relationships preserve geometry, reject atomically and use stable explicit priority',()=>{
 const layout=make(),added=layout.add(rightOf('caption','photo',{gap:24}),alignTop('photo','caption'),equalWidth('photo','caption'));
 assert.ok(added.ok);assert.ok(layout.edit('photo',{x:100}).ok);assert.equal(layout.values.caption.x,264);
 const before=layout.snapshot,rejected=layout.add(alignLeft('photo','caption'));assert.equal(rejected.reason,'conflict');assert.deepEqual(layout.snapshot,before);assert.equal(rejected.conflicts.length,2);
 assert.ok(layout.remove(added.handle).ok);assert.equal(layout.snapshot.rules.length,0);layout.undo();assert.equal(layout.snapshot.rules.length,3);
 layout.deleteObject('caption');assert.equal(layout.snapshot.rules.length,0);layout.undo();assert.equal(layout.snapshot.rules.length,3);
 const values=layout.values;values.photo.x=999;assert.equal(layout.values.photo.x,100);
 assert.equal(layout.edit('photo',{x:80,width:200}).reason,'invalid');assert.equal(layout.resize({width:100}).reason,'conflict');
 const p=createLayout({bounds:{width:760,height:420},priority:['b','a'],objects:{a:{x:32,y:60,width:80,height:80},b:{x:130,y:130,width:80,height:80}}});p.add(alignTop('a','b'));assert.equal(p.values.a.y,130);
});
test('gesture commits one undo step, cancels previews, and isolates lifecycle',()=>{
 const layout=make();layout.add(rightOf('caption','photo',{gap:24}));const before=layout.values;
 const session=layout.beginEdit('photo');for(let i=0;i<10;i++)assert.ok(session.update({x:100+i}).ok);
 assert.throws(()=>layout.undo(),/active edit/);session.commit();assert.throws(()=>session.update({x:20}),/closed/);
 layout.undo();assert.deepEqual(layout.values,before);layout.redo();assert.equal(layout.values.photo.x,109);
 const cancel=layout.beginEdit('photo');cancel.update({x:200});cancel.cancel();assert.equal(layout.values.photo.x,109);
 assert.equal(layout.add(pinX('missing',30)).reason,'invalid');assert.equal(layout.remove('missing').reason,'invalid');
});
test('width allocator honors priorities, rejects bad budgets, snapshots options, and restores history',()=>{
 const min=[80,80,80],panels=shareWidth(['a','b','c'],{total:600,min,preferredRatio:[2,1,1]});min[0]=1000;
 assert.deepEqual(panels.values,{a:300,b:150,c:150});panels.edit('a',400);assert.deepEqual(panels.values,{a:400,b:100,c:100});
 const before=panels.values;assert.equal(panels.configure({total:200}).reason,'conflict');assert.deepEqual(panels.values,before);panels.undo();assert.deepEqual(panels.values,{a:300,b:150,c:150});panels.redo();assert.deepEqual(panels.values,before);
 assert.equal(panels.configure(null).reason,'invalid');assert.equal(panels.edit('a',NaN).reason,'invalid');assert.equal(panels.configure({preferredRatio:[0,1,1]}).reason,'invalid');assert.throws(()=>shareWidth(['a','a','c'],{total:600}),/unique/);
});
test('optional affine API supports coupled bounds and preferences with explicit failure',async()=>{
 const {variable,equal,atLeast,solveAffine}=await import('../investigations/retired-api/relationships/affine.mjs');
 const a=variable('a'),b=variable('b');const answer=await solveAffine([equal(a.plus(b),600),atLeast(a,80),atLeast(b,80),equal(a,400,{strength:'strong'})]);
 assert.ok(answer.ok,JSON.stringify(answer));assert.deepEqual(answer.values,{a:400,b:200});
 assert.equal((await solveAffine([equal(a,10),equal(a,20)])).reason,'conflict');assert.throws(()=>a.times(b),/scalars/);assert.throws(()=>variable('a; evil'),/identifier/);
});
test('names, references and mixed targets have identical relationship semantics',()=>{
 const photo={x:32,y:60,width:140,height:90},caption={x:196,y:60,width:140,height:90};
 const layout=createLayout({bounds:{width:760,height:420},objects:{photo,caption},priority:[photo,'caption']}),named=make();
 const rules=[rightOf(caption,photo,{gap:24}),alignTop(photo,'caption'),equalWidth('photo',caption)];
 assert.ok(layout.add(...rules).ok);assert.ok(named.add(rightOf('caption','photo',{gap:24}),alignTop('photo','caption'),equalWidth('photo','caption')).ok);
 assert.deepEqual(layout.edit(photo,{x:100}).values,named.edit('photo',{x:100}).values);
 const session=layout.beginEdit(caption);assert.ok(session.update({width:180}).ok);session.commit();named.edit('caption',{width:180});assert.deepEqual(layout.values,named.values);
 layout.add(equalHeight(photo,caption));named.add(equalHeight('photo','caption'));assert.deepEqual(layout.edit(caption,{height:120}).values,named.edit('caption',{height:120}).values);
 assert.ok(layout.add(pinX(photo,100)).ok);
 assert.deepEqual(JSON.parse(JSON.stringify(layout.snapshot)),layout.snapshot);
 assert.ok(layout.snapshot.rules.every(r=>typeof r.from==='string'&&(r.to===undefined||typeof r.to==='string')));
 const conflict=layout.add(alignLeft(photo,caption));assert.equal(conflict.reason,'conflict');assert.ok(conflict.conflicts.every(r=>typeof r.from==='string'));
 assert.equal(rules[0].from,photo);assert.equal(rules[0].to,caption);
});
test('object identity is layout-scoped, with no implicit lookup by properties or copied state',()=>{
 const photo=Object.freeze({x:32,y:60,width:140,height:90}),caption={x:196,y:60,width:140,height:90};
 const layout=createLayout({bounds:{width:760,height:420},objects:{photo,caption}}),before=layout.snapshot;
 for(const unknown of [{...photo},{...photo,id:'photo'},layout.values.photo,layout.snapshot.nodes[0],null,undefined]){
  assert.equal(layout.edit(unknown,{x:100}).reason,'invalid');assert.equal(layout.deleteObject(unknown).reason,'invalid');assert.equal(layout.add(equalWidth(photo,unknown)).reason,'invalid');assert.throws(()=>layout.beginEdit(unknown),/Unknown object reference/);
 }
 assert.deepEqual(layout.snapshot,before);assert.equal(layout.canUndo,false);
 const other=make();assert.equal(other.edit(photo,{x:100}).reason,'invalid');
 assert.ok(layout.edit(photo,{x:100}).ok);assert.equal(photo.x,32);
 caption.x=500;assert.equal(layout.values.caption.x,196);assert.ok(layout.add(equalWidth(photo,caption)).ok);
});
test('ambiguous registration and duplicate reference priorities are rejected',()=>{
 const photo={x:32,y:60,width:140,height:90},caption={...photo};
 assert.throws(()=>createLayout({bounds:{width:760,height:420},objects:{photo,caption:photo}}),/multiple names/);
 assert.throws(()=>createLayout({bounds:{width:760,height:420},objects:{photo,caption},priority:['photo',photo]}),/exactly once/);
 const layout=createLayout({bounds:{width:760,height:420},objects:{photo,caption}}),before=layout.snapshot;
 assert.equal(layout.addObject('duplicate',photo).reason,'invalid');assert.deepEqual(layout.snapshot,before);
 const bad={x:30,y:40,width:NaN,height:80};assert.equal(layout.addObject('bad',bad).reason,'invalid');assert.equal(layout.edit(bad,{x:70}).reason,'invalid');
 const duplicateName={x:40,y:40,width:80,height:80};assert.equal(layout.addObject('photo',duplicateName).reason,'invalid');assert.equal(layout.edit(duplicateName,{x:70}).reason,'invalid');assert.ok(layout.edit(photo,{x:70}).ok);
});
test('delete, name reuse, undo and redo preserve the original object identities',()=>{
 const photo={x:32,y:60,width:140,height:90},caption={x:196,y:60,width:140,height:90},replacement={x:400,y:80,width:100,height:80};
 const layout=createLayout({bounds:{width:760,height:420},objects:{photo,caption}});
 layout.add(rightOf(caption,photo,{gap:24}));assert.ok(layout.deleteObject(photo).ok);assert.equal(layout.snapshot.rules.length,0);assert.equal(layout.edit(photo,{x:70}).reason,'invalid');
 assert.ok(layout.addObject('photo',replacement).ok);assert.equal(layout.edit(photo,{x:70}).reason,'invalid');assert.ok(layout.beginEdit(replacement).cancel().ok);
 layout.undo();assert.equal(layout.edit(replacement,{x:70}).reason,'invalid');layout.undo();assert.equal(layout.snapshot.rules.length,1);assert.ok(layout.beginEdit(photo).cancel().ok);assert.equal(layout.edit(replacement,{x:70}).reason,'invalid');
 layout.redo();assert.equal(layout.edit(photo,{x:70}).reason,'invalid');layout.redo();assert.ok(layout.beginEdit(replacement).cancel().ok);assert.equal(layout.edit(photo,{x:70}).reason,'invalid');
});
test('registering an object later enables existing descriptors and gesture undo preserves references',()=>{
 const photo={x:32,y:60,width:140,height:90},caption={x:196,y:60,width:140,height:90};
 const descriptor=equalWidth(photo,caption),layout=createLayout({bounds:{width:760,height:420},objects:{photo}});
 assert.equal(layout.add(descriptor).reason,'invalid');assert.ok(layout.addObject('caption',caption).ok);assert.ok(layout.add(descriptor).ok);
 const gesture=layout.beginEdit(photo);gesture.update({width:200});gesture.update({width:220});gesture.commit();layout.undo();assert.equal(layout.values.caption.width,140);layout.redo();assert.equal(layout.values.caption.width,220);
 const cancel=layout.beginEdit(caption);cancel.update({width:300});cancel.cancel();assert.equal(layout.values.photo.width,220);assert.ok(layout.edit(photo,{x:80}).ok);
});
