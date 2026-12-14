import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,share,distribute,equal,atLeast,atMost} from '../model/index.mjs';
import {fromSnapshot} from '../model/layout.mjs';
const make=()=>createLayout({bounds:{width:900,height:700},objects:{a:{x:32,y:60,width:140,height:90},b:{x:220,y:200,width:100,height:80},c:{x:500,y:350,width:120,height:60}}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
test('share derived edges and cross-axis properties with unequal sizes',()=>{
 const l=make(),a=l.object('a'),b=l.object('b'),c=l.object('c');assert.ok(l.add(share([a.right,b.right,c.right]),share([a.height,b.width]),share([b.bottom,c.bottom])).ok);
 const v=l.values;near(v.a.x+v.a.width,v.b.x+v.b.width);near(v.b.x+v.b.width,v.c.x+v.c.width);near(v.a.height,v.b.width);near(v.b.y+v.b.height,v.c.y+v.c.height);
 assert.ok(l.edit(a.right,600).ok);near(l.values.a.x+l.values.a.width,600);
});
test('distribution handles width or height, arbitrary membership and expression totals',()=>{
 for(const axis of ['width','height']){const l=make(),a=l.object('a'),b=l.object('b'),c=l.object('c');const added=l.add(distribute([a[axis],b[axis],c[axis]],{total:l.container[axis].plus(-100),min:50,ratio:[2,1,1]}));assert.ok(added.ok);const v=l.values;near(v.a[axis],2*v.b[axis]);near(v.b[axis],v.c[axis]);near(Object.values(v).reduce((sum,n)=>sum+n[axis],0),(axis==='width'?900:700)-100);
 assert.ok(l.edit(a[axis],300).ok);near(l.values.a[axis],300);assert.ok(l.resize({[axis]:1000}).ok);near(Object.values(l.values).reduce((s,n)=>s+n[axis],0),900);
 const before=l.snapshot;const failed=l.replace(added.handle,distribute([a[axis],b[axis],c[axis]],{total:100,min:50}));assert.equal(failed.category,'conflict');assert.deepEqual(l.snapshot,before);
 }
});
test('foreign, stale, and copied references are rejected; undo restores identity',()=>{
 const original={x:32,y:60,width:100,height:80},l=createLayout({bounds:{width:600,height:400},objects:{a:original,b:{...original,x:220}}}),a=l.object(original),b=l.object('b');
 assert.throws(()=>share([a.width,make().object('a').width]),/different/);assert.throws(()=>l.object({...original}),/Unknown/);
 l.add(share([a.width,b.width]));l.deleteObject(original);assert.equal(l.snapshot.rules.length,0);assert.equal(l.add(equal(a.width,100)).category,'missing');l.undo();assert.ok(l.add(equal(a.width,100)).ok);
});
test('atomic conflicts, grouped handles, history, gesture cancellation and closed sessions',()=>{
 const l=make(),a=l.object('a'),b=l.object('b');const added=l.add(equal(b.left,a.right.plus(24)),share([a.width,b.width]));assert.ok(added.ok);const before=l.snapshot;
 assert.equal(l.add(share([a.left,b.left])).category,'conflict');assert.deepEqual(l.snapshot,before);
 const gesture=l.beginEdit(a);gesture.update({x:80,y:100});gesture.cancel();assert.deepEqual(l.snapshot,before);assert.throws(()=>gesture.update({x:50}));
 const move=l.beginEdit(a.width);move.update(160);move.update(180);move.commit();near(l.values.a.width,180);l.undo();assert.deepEqual(l.snapshot,before);l.redo();near(l.values.a.width,180);
 assert.ok(l.remove(added.handle).ok);assert.equal(l.snapshot.rules.length,0);
});
test('snapshot restores generic constraints and group identities',()=>{
 const l=make(),a=l.object('a'),b=l.object('b');l.add(share([a.centerX,b.centerX]),atLeast(a.width,100),atMost(a.height,150));const restored=fromSnapshot(l.snapshot);assert.deepEqual(restored.snapshot.rules,l.snapshot.rules);for(const id of Object.keys(l.values))for(const key of ['x','y','width','height'])near(restored.values[id][key],l.values[id][key]);
 const bad=l.snapshot;bad.rules[0].expressions[0].terms['missing.width']=1;assert.throws(()=>fromSnapshot(bad));
});
test('descriptor inputs are copied, invalid ratios and duplicate targets fail explicitly',()=>{
 const l=make(),a=l.object('a'),b=l.object('b'),ratio=[2,1];const rule=distribute([a.width,b.width],{total:300,ratio});ratio[0]=90;assert.ok(l.add(rule).ok);near(l.values.a.width,200);
 assert.throws(()=>distribute([a.width,a.width],{total:300}));assert.throws(()=>distribute([a.width,b.width],{total:300,ratio:[0,1]}));assert.equal(l.edit('missing',{x:40}).category,'missing');
});

test('layout geometry is numeric Rect/Size input and symbolic Rect<Expression> output',()=>{
 const layout=createLayout({bounds:{width:400,height:300},objects:{a:{x:20,y:30,width:100,height:60}}});
 const a=layout.refs.a;
 // Symbolic reference: a Rect of expressions plus derived edges and centers, all read-only.
 assert.deepEqual(Object.keys(a).sort(),['bottom','centerX','centerY','height','left','right','top','width','x','y']);
 assert.ok(Object.isFrozen(a)&&Object.isFrozen(layout.container));
 const read=ref=>Object.fromEntries(Object.entries(ref).map(([key,expression])=>[key,layout.value(expression)]));
 assert.deepEqual(read(a),{x:20,y:30,width:100,height:60,left:20,top:30,right:120,bottom:90,centerX:70,centerY:60});
 assert.deepEqual(read(layout.container),{x:0,y:0,width:400,height:300,left:0,top:0,right:400,bottom:300,centerX:200,centerY:150});
 // Partial<Rect> edits, Partial<Size> resizes.
 assert.ok(layout.edit('a',{x:40}).ok);assert.ok(layout.edit('a',{y:50,height:70}).ok);
 assert.deepEqual(layout.values.a,{x:40,y:50,width:100,height:70});
 assert.ok(layout.resize({width:500}).ok);assert.equal(layout.value('container.right'),500);
 assert.ok(layout.resize({height:350}).ok);
 // Size does not accept position, and Rect patches do not accept edges.
 for(const patch of [{x:1,width:2,height:3,right:9},{left:5},{centerX:5},{}])assert.equal(layout.edit('a',patch).ok,false);
 for(const bounds of [{x:1},{width:300,y:2},{},{right:30}])assert.equal(layout.resize(bounds).ok,false);
});
test('CSS lengths and other non-numbers are rejected as numeric geometry',()=>{
 const objects={a:{x:20,y:30,width:100,height:60}};
 const bad=['12px','50%','2rem','calc(10px + 1em)','auto','1e2','',' 10 ',null,undefined,true,NaN,Infinity,2e6,[10],{valueOf:()=>10}];
 for(const value of bad){
  assert.throws(()=>createLayout({bounds:{width:value,height:300},objects}),TypeError,String(value));
  assert.throws(()=>createLayout({bounds:{width:400,height:300},objects:{a:{...objects.a,x:value}}}),TypeError,String(value));
  const layout=createLayout({bounds:{width:400,height:300},objects}),before=layout.snapshot;
  for(const result of [layout.edit('a',{width:value}),layout.resize({width:value}),layout.addObject('b',{x:10,y:10,width:value,height:60}),layout.edit('a.width',value)]){
   assert.equal(result.ok,false,String(value));assert.ok(['invalid','missing'].includes(result.category));
  }
  assert.deepEqual(layout.snapshot,before);
  assert.throws(()=>equal(layout.refs.a.width,value),TypeError,String(value));
 }
});
