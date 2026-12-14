import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createPalette,createModel,equal,share} from '../model/index.mjs';
import * as recipes from '../model/recipes.mjs';
const make=()=>createLayout({bounds:{width:900,height:700},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:250,width:90,height:100},c:{x:500,y:400,width:80,height:90}}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
test('dimension and alignment recipes produce exactly the primitive model and survive edits',()=>{
 for(const [name,key]of Object.entries({equalWidth:'width',equalHeight:'height',alignLeft:'left',alignRight:'right',alignTop:'top',alignBottom:'bottom',alignCenterX:'centerX',alignCenterY:'centerY'})){
  const a=make(),b=make(),refs=['a','b','c'].map(a.object),others=['a','b','c'].map(b.object);
  assert.ok(a.add(recipes[name](refs)).ok);b.add(share(others.map(r=>r[key])));assert.deepEqual(a.snapshot,b.snapshot);
  a.edit(refs[0][key],180);b.edit(others[0][key],180);assert.deepEqual(a.values,b.values);near(a.value(refs[0][key]),a.value(refs[2][key]));
 }
});
test('directional recipes have explicit signed gaps and compose with owned expressions',()=>{
 for(const [name,left,right,sign]of [['rightOf','left','right',1],['leftOf','right','left',-1],['above','bottom','top',-1],['below','top','bottom',1]]){
  const m=make(),a=m.object('a'),b=m.object('b');const added=m.add(recipes[name](a,b,{gap:24}));assert.ok(added.ok);near(m.value(a[left]),m.value(b[right])+sign*24);
  m.edit(b,{x:350,y:300});near(m.value(a[left]),m.value(b[right])+sign*24);
  assert.ok(m.replace(added.handle,recipes[name](a,b,{gap:-10})).ok);near(m.value(a[left]),m.value(b[right])-sign*10);
 }
 const m=make(),a=m.object('a'),b=m.object('b');assert.ok(m.add(recipes.rightOf(b,a,{gap:a.width.dividedBy(2)})).ok);near(m.value(b.left),m.value(a.right)+m.value(a.width)/2);
});
test('multi-rule recipes are atomic groups with normal replace, remove, and undo',()=>{
 const m=make(),a=m.object('a'),b=m.object('b'),before=m.snapshot;
 const added=m.add(recipes.centerOn(a,b));assert.ok(added.ok);assert.equal(added.handle.ids.length,2);near(m.value(a.centerX),m.value(b.centerX));near(m.value(a.centerY),m.value(b.centerY));m.undo();assert.deepEqual(m.snapshot,before);m.redo();
 const replaced=m.replace(added.handle,recipes.equalSize([a,b]));assert.ok(replaced.ok);near(m.value(a.width),m.value(b.width));near(m.value(a.height),m.value(b.height));assert.ok(m.remove(replaced.handle).ok);assert.equal(m.snapshot.rules.length,0);
 const n=make(),x=n.object('a'),y=n.object('b');n.add(equal(x.height,80),equal(y.height,100));const accepted=n.snapshot;assert.equal(n.add(recipes.equalSize([x,y])).category,'conflict');assert.deepEqual(n.snapshot,accepted);
});
test('recipes reject raw objects, foreign owners, duplicate targets and stale references',()=>{
 const m=make(),a=m.object('a');assert.throws(()=>recipes.equalWidth([{width:120},{width:120}]),/model-owned/);assert.throws(()=>recipes.equalWidth([a]),/2–16/);assert.throws(()=>recipes.alignRight([a,a]),/distinct/);assert.throws(()=>recipes.rightOf(a,make().object('b')),/different/);
 const b=m.object('b');m.deleteObject('b');assert.equal(m.add(recipes.rightOf(a,b)).category,'missing');
 const scalar=createModel({values:{width:100}});assert.throws(()=>recipes.rightOf(a,m.object('c'),{gap:scalar.variable('width')}),/different/);
});
test('complement is just a hue equality; existing gamut rejection and history still apply',()=>{
 const p=createPalette({colors:{base:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210}}}),base=p.color('base'),accent=p.color('accent');
 assert.ok(p.add(recipes.complementary(accent,base)).ok);p.edit(base.hue,400);near(p.value(accent.hue),580);assert.match(p.css('accent'),/220/);p.undo();near(p.value(base.hue),30);
 const accepted=p.snapshot;assert.equal(p.add(equal(accent.chroma,.5)).category,'conflict');assert.deepEqual(p.snapshot,accepted);
});
