import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,share} from '../model/index.mjs';
import {equalWidth,equalSize,centerOn,rightOf,complementary} from '../model/recipes.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const layout=()=>createLayout({bounds:{width:700,height:500},objects:{a:{x:20,y:20,width:120,height:80},b:{x:250,y:200,width:100,height:100}}});
const palette=()=>createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210}}});
test('recipes forward preferences and reject retired call shapes',()=>{
 const m=layout(),a=m.object('a'),b=m.object('b');
 const r=m.add([equal(a.width,120),equal(b.width,100)],equalWidth([a,b],{strength:'weak',weight:3}));assert.ok(r.ok);near(m.values.a.width,120);near(m.values.b.width,100);assert.equal(m.snapshot.rules.at(-1).weight,3);
 assert.throws(()=>equalWidth(a,b),/array/);assert.throws(()=>rightOf(a,b,24),/options object/);assert.throws(()=>rightOf(a,b,a.width),/options object/);assert.throws(()=>equalWidth([a,b],2),/options object/);
 assert.ok(m.add(rightOf(b,a,{gap:24,strength:'medium',weight:2})).ok);assert.equal(m.snapshot.rules.at(-1).strength,'medium');
 const p=palette(),x=p.color('brand'),y=p.color('accent');assert.ok(p.add(equal(x.hue,30),equal(y.hue,40),complementary(y,x,{strength:'weak'})).ok);near(p.value(y.hue),40);
});
test('nested groups commit, replace, remove and undo atomically in both model kinds',()=>{
 for(const m of [createModel({values:{x:10,y:20}}),layout()]){
  const scalar=!m.object,x=m.variable(scalar?'x':'a.width'),y=m.variable(scalar?'y':'b.width'),before=m.snapshot;
  const r=m.add([[equal(x,100)],[share([x,y])]]);assert.ok(r.ok);assert.equal(r.handle.ids.length,2);near(m.value(y),100);m.undo();assert.deepEqual(m.snapshot,before);m.redo();
  const accepted=m.snapshot;assert.equal(m.replace(r.handle,[[equal(x,100)],[equal(x,200)]]).reason,'conflict');assert.deepEqual(m.snapshot,accepted);
  const cycle=[];cycle.push(cycle);for(const invalid of [cycle,[[],[]],[null],Array.from({length:65},()=>equal(x,100))]){assert.equal(m.add(invalid).reason,'invalid');assert.deepEqual(m.snapshot,accepted);}
  const replaced=m.replace(r.handle,[[equal(x,150),share([x,y])]]);assert.ok(replaced.ok);near(m.value(y),150);assert.ok(m.remove(replaced.handle).ok);
 }
 const m=layout(),a=m.object('a'),b=m.object('b');assert.ok(m.add([centerOn(a,b),[equalSize([a,b],{strength:'strong'})]]).ok);assert.equal(m.snapshot.rules.length,4);
});
test('palette channel patches are simultaneous, undoable, and reject without partial changes',()=>{
 const p=palette(),brand=p.color('brand');const before=p.snapshot;
 // Black is valid only when lightness and chroma change together.
 assert.equal(p.edit(brand.lightness,0).reason,'domain');assert.ok(p.edit(brand,{lightness:0,chroma:0,hue:70}).ok);near(p.values.brand.lightness,0);near(p.values.brand.chroma,0);near(p.values.brand.hue,70);
 p.undo();assert.deepEqual(p.snapshot,before);p.redo();near(p.values.brand.lightness,0);
 const accepted=p.snapshot;for(const patch of [{lightness:.6,chroma:.5},{hue:NaN},{unknown:1},{},[]]){assert.equal(p.edit('brand',patch).ok,false);assert.deepEqual(p.snapshot,accepted);}
 assert.equal(p.edit(brand,40).reason,'invalid');assert.equal(p.edit(brand.hue,{hue:40}).reason,'invalid');assert.equal(p.edit(palette().color('brand'),{hue:70}).reason,'invalid');
});
test('palette and layout gestures accept only their selected target shape',()=>{
 const p=palette(),before=p.snapshot,gesture=p.beginEdit('brand');assert.equal(gesture.update(40).reason,'invalid');assert.ok(gesture.update({hue:70,chroma:.06}).ok);assert.equal(gesture.update({chroma:.5}).reason,'domain');near(p.values.brand.hue,70);gesture.commit();p.undo();assert.deepEqual(p.snapshot,before);assert.throws(()=>gesture.update({hue:30}),/closed/);
 const scalar=p.beginEdit('brand.hue');assert.equal(scalar.update({hue:60}).reason,'invalid');scalar.update(60);scalar.cancel();assert.deepEqual(p.snapshot,before);
 const m=layout(),object=m.beginEdit('a');assert.equal(object.update(42).reason,'invalid');assert.ok(object.update({x:42}).ok);object.cancel();const width=m.beginEdit('a.width');assert.equal(width.update({width:140}).reason,'invalid');width.cancel();
});
