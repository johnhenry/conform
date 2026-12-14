import test from 'node:test';
import assert from 'node:assert/strict';
import {createModel,createPalette,createLayout,share,equal,atLeast,atMost,distribute,sum} from '../model/index.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
test('nested owned variables, arithmetic, bounds, equality and atomic history',()=>{
 const m=createModel({values:{spacing:{small:8,large:24},budget:100},bounds:{'spacing.small':{min:0,max:20}}}),small=m.variable('spacing.small'),large=m.variable('spacing.large');
 assert.equal(small,m.variable('spacing.small'));assert.equal(m.add(equal(large,small.times(3))).ok,true);
 assert.equal(m.edit(small,12).ok,true);near(m.values.spacing.large,36);near(m.value(sum([large,small]).minus(4).dividedBy(2)),22);
 const before=m.snapshot;assert.equal(m.add(atMost(large,-1)).category,'conflict');assert.deepEqual(m.snapshot,before);
 assert.equal(m.undo().ok,true);near(m.values.spacing.small,8);m.redo();near(m.values.spacing.small,12);
 const foreign=createModel({values:{x:1}});assert.throws(()=>share([small,foreign.variable('x')]),/different/);assert.equal(m.add(equal(foreign.variable('x'),1)).category,'missing');
 assert.throws(()=>small.dividedBy(0),/zero/);assert.throws(()=>m.variable('missing'),/Unknown/);
 const detached=m.values;detached.spacing.small=99;near(m.value('spacing.small'),12);
});
test('scalar distribution, replace, grouped undo and closed gesture semantics',()=>{
 const m=createModel({values:{a:300,b:150,c:150}}),refs=['a','b','c'].map(m.variable);
 const r=m.add(distribute(refs,{total:600,min:80,ratio:[2,1,1]}));assert.equal(r.ok,true);
 const gesture=m.beginEdit('a');gesture.update(400);gesture.update(420);near(m.values.a,420);near(Object.values(m.values).reduce((a,b)=>a+b),600);assert.throws(()=>m.undo(),/gesture/);gesture.commit();m.undo();near(m.values.a,300);assert.throws(()=>gesture.update(5),/closed/);
 const before=m.snapshot;assert.equal(m.replace(r.handle,distribute(refs,{total:100,min:80})).category,'conflict');assert.deepEqual(m.snapshot,before);
 assert.equal(m.replace(r.handle,share(refs)).ok,true);near(m.values.a,m.values.b);assert.equal(m.remove(r.handle).category,'missing');
 const cancelled=m.beginEdit(refs[0]);cancelled.update(280);cancelled.cancel();near(m.values.a,m.values.b);
});
test('palette uses the same references, wraps output hue and rejects gamut atomically',()=>{
 const original={lightness:.65,chroma:.08,hue:30};const p=createPalette({colors:{brand:original,accent:{lightness:.65,chroma:.08,hue:210}}});
 const a=p.color(original),b=p.color('accent');assert.equal(a,p.color('brand'));assert.equal(a.hue,p.variable('brand.hue'));
 assert.equal(p.add(share([a.lightness,b.lightness]),share([a.chroma,b.chroma]),equal(b.hue,a.hue.plus(180))).ok,true);
 p.edit(a.hue,400);near(p.values.accent.hue,580);assert.match(p.css(b),/220/);
 const before=p.snapshot;const rejected=p.add(equal(a.chroma,.5));assert.equal(rejected.category,'conflict');assert.deepEqual(p.snapshot,before);
 const gesture=p.beginEdit(a.chroma);assert.equal(gesture.update(.5).category,'conflict');assert.deepEqual(p.snapshot,before);gesture.cancel();
 p.undo();near(p.values.brand.hue,30);p.redo();near(p.values.brand.hue,400);
 assert.throws(()=>p.color({...original}),/Unknown/);
 assert.throws(()=>createPalette({colors:{bad:{lightness:.6,chroma:.5,hue:30}}}),/outside sRGB/);
 const wide=createPalette({gamut:'css',colors:{wide:{lightness:.6,chroma:.5,hue:-30}}});assert.match(wide.css('wide'),/330/);
});
test('sRGB neutral endpoints and numerical bounds are accepted',()=>{
 const p=createPalette({colors:{black:{lightness:0,chroma:0,hue:0},white:{lightness:1,chroma:0,hue:0}}});
 assert.match(p.css('white'),/oklch\(1 0 0 \/ 1\)/);
 assert.throws(()=>createPalette({colors:{bad:{lightness:NaN,chroma:0,hue:0}}}),/finite/);
 assert.throws(()=>createModel({values:{x:1},bounds:{absent:{min:0}}}),/Unknown/);
});
test('layout variables alias derived geometry and support expression evaluation',()=>{
 const m=createLayout({bounds:{width:600,height:400},objects:{a:{x:20,y:20,width:100,height:100}}});
 assert.equal(m.variable('a.right'),m.object('a').right);near(m.value(m.variable('a.right')),120);
 assert.equal(m.add(equal(m.variable('a.right'),200)).ok,true);near(m.value(m.object('a').right),200);
 assert.equal(m.add(atLeast(m.variable('a.height'),150)).ok,true);
});
test('layout paths, named edits and root namespace remain unambiguous',()=>{
 const options={bounds:{width:600,height:400},objects:{photoCard:{x:20,y:20,width:100,height:100}}};
 const m=createLayout(options);assert.equal(m.variable('container.width'),m.container.width);assert.equal(m.edit('photoCard.right',220).ok,true);near(m.value('photoCard.right'),220);
 const g=m.beginEdit('photoCard.width');g.update(150);g.cancel();near(m.value('photoCard.width'),100);
 assert.throws(()=>createLayout({...options,objects:{container:options.objects.photoCard}}),/reserved/);
});
test('cancelled terms and constant tolerances match between geometry and scalars',()=>{
 for(const offset of [0,1e-9,1]){
  const scalar=createModel({values:{x:20}}),layout=createLayout({bounds:{width:400,height:300},objects:{a:{x:20,y:20,width:80,height:80}}});
  const x=scalar.variable('x'),left=layout.variable('a.left');
  assert.equal(scalar.add(equal(x.minus(x),offset)).ok,layout.add(equal(left.minus(left),offset)).ok);
 }
});

test('refs preserve model identity, nested paths, structural changes and history',()=>{
 const m=createModel({values:{clip:{start:2,end:8}}});
 assert.equal(m.refs.clip.start,m.variable('clip.start'));assert.ok(Object.isFrozen(m.refs.clip));
 const p=createPalette({colors:{ink:{lightness:.5,chroma:0,hue:0}}});
 assert.equal(p.refs.ink,p.color('ink'));assert.ok(p.edit(p.refs.ink,{hue:50}).ok);
 const box={x:16,y:16,width:80,height:80};
 const l=createLayout({bounds:{width:400,height:300},objects:{a:box,b:{...box}}});
 const {refs}=l;assert.equal(refs.a,l.object(box));assert.ok(Object.isFrozen(refs));
 l.deleteObject('a');assert.equal(l.refs.a,undefined);l.addObject('a',{...box});
 assert.notEqual(l.refs.a,refs.a);assert.equal(l.edit(refs.a.width,90).ok,false);
 l.undo();l.undo();assert.equal(l.refs.a,refs.a);
});
