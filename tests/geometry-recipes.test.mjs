import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,equal,share,atLeast,atMost} from '../model/index.mjs';
import {nonlinear} from '../model/nonlinear.mjs';
import * as recipes from '../model/recipes.mjs';
const {align,matchSize,adjacent,inside,centerIn,aspectRatio,span}=recipes;
const make=(extra={})=>createLayout({bounds:{width:900,height:700},objects:{
 a:{x:40,y:40,width:120,height:80},b:{x:300,y:250,width:90,height:100},c:{x:500,y:400,width:80,height:90},frame:{x:20,y:20,width:700,height:500},...extra}});
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-6,`${message??''} ${a} != ${b}`);
const refs=m=>Object.fromEntries(['a','b','c','frame'].map(n=>[n,m.object(n)]));

test('align is the parameterized form of the six named alignments',()=>{
 for(const [edge,named] of Object.entries({left:'alignLeft',right:'alignRight',top:'alignTop',bottom:'alignBottom',centerX:'alignCenterX',centerY:'alignCenterY'})){
  const x=make(),y=make();
  const {a,b,c}=refs(x),r=refs(y);
  assert.ok(x.add(align([a,b,c],edge)).ok);assert.ok(y.add(recipes[named]([r.a,r.b,r.c])).ok);
  assert.deepEqual(x.snapshot,y.snapshot,edge);
  x.edit(a[edge],a[edge]===undefined?0:x.value(a[edge])+30);
  near(x.value(a[edge]),x.value(c[edge]));
 }
 const m=make(),{a,b}=refs(m);
 assert.throws(()=>align([a,b],'middle'),/edge/);
 assert.throws(()=>align([a,b]),/Unexpected|edge/);
 assert.throws(()=>align([a,b],'left',{gap:2}),/options/);
 assert.throws(()=>align(a,'left'),/array/);
});

test('matchSize shares one or both dimensions in either edit direction',()=>{
 const m=make(),{a,b,c}=refs(m);
 const both=m.add(matchSize([a,b,c]));assert.ok(both.ok);assert.equal(both.handle.ids.length,2);
 m.edit(a,{width:150,height:60});
 for(const o of [b,c]){near(m.value(o.width),150);near(m.value(o.height),60);}
 m.edit(c,{width:100});
 near(m.value(a.width),100);
 assert.ok(m.remove(both.handle).ok);
 m.edit(a,{width:30});near(m.value(b.width),100,'rule removal frees the others');
 const w=m.add(matchSize([a,b],{dimension:'width'}));assert.equal(w.handle.ids.length,1);
 const h=m.add(matchSize([a,b],{dimension:'height',strength:'weak'}));assert.equal(h.handle.ids.length,1);
 assert.equal(m.rules.at(-1).strength,'weak');
 assert.throws(()=>matchSize([a,b],{dimension:'depth'}),/dimension/);
 const fixedA=make(),fa=fixedA.object('a'),fb=fixedA.object('b');
 fixedA.add(equal(fa.width,100),equal(fb.width,200));
 const before=fixedA.snapshot;
 const bad=fixedA.add(matchSize([fa,fb],{dimension:'width'}));
 assert.equal(bad.ok,false);assert.equal(bad.reason,'infeasible');assert.deepEqual(fixedA.snapshot,before);
});

test('adjacent places on any side with a gap and optionally aligns the cross axis',()=>{
 for(const [side,named] of Object.entries({right:'rightOf',left:'leftOf',above:'above',below:'below'})){
  const x=make(),y=make();
  const g=x.add(adjacent(x.object('a'),x.object('b'),side,{gap:24}));
  y.add(recipes[named](y.object('a'),y.object('b'),{gap:24}));
  assert.ok(g.ok);assert.deepEqual(x.snapshot,y.snapshot,side);
 }
 const m=make(),{a,b}=refs(m);
 const placed=m.add(adjacent(a,b,'right',{gap:10,align:'center'}));
 assert.equal(placed.handle.ids.length,2);
 const hold=()=>{near(m.value(a.left),m.value(b.right)+10);near(m.value(a.centerY),m.value(b.centerY));};
 hold();
 m.edit(b,{x:420,y:300});hold();   // anchor moves, item follows
 m.edit(a,{x:700,y:100});hold();   // item moves, anchor follows
 for(const [align,edge] of [['start','top'],['end','bottom']]){
  const n=make(),x=n.object('a'),y=n.object('b');
  assert.ok(n.add(adjacent(x,y,'below',{align:align==='start'?'start':'end'})).ok);
  near(n.value(x.top),n.value(y.bottom));
  near(n.value(x[align==='start'?'left':'right']),n.value(y[align==='start'?'left':'right']));
  void edge;
 }
 assert.throws(()=>adjacent(a,b,'beside'),/side/);
 assert.throws(()=>adjacent(a,b,'right',{align:'middle'}),/align/);
 assert.throws(()=>adjacent(a,b,'right',{inset:3}),/options/);
 assert.throws(()=>adjacent(a,b),/side|Unexpected/);
 assert.ok(m.remove(placed.handle).ok);m.edit(b,{x:100});assert.ok(m.value(a.left)>400);
});

test('inside keeps an item within its container, with a shared or per-side inset',()=>{
 const m=make(),{a,frame}=refs(m);
 const held=m.add(inside(a,frame,{inset:{top:10,right:20,bottom:30,left:40}}));
 assert.ok(held.ok);assert.equal(held.handle.ids.length,4);
 const limits=()=>({left:m.value(frame.left)+40,right:m.value(frame.right)-20,top:m.value(frame.top)+10,bottom:m.value(frame.bottom)-30});
 // Editing the item past each side is limited: the edit is adjusted.
 const far=m.edit(a,{x:5000,y:5000});
 assert.equal(far.outcome,'adjusted');
 near(m.value(a.right),limits().right);near(m.value(a.bottom),limits().bottom);
 m.edit(a,{x:-500,y:-500});
 near(m.value(a.left),limits().left);near(m.value(a.top),limits().top);
 // The other direction: shrinking or moving the container pushes the item.
 m.edit(a,{x:300,y:200});
 m.edit(frame,{x:250,y:150,width:400,height:300});
 assert.ok(m.value(a.left)>=m.value(frame.left)+40-1e-6);assert.ok(m.value(a.right)<=m.value(frame.right)-20+1e-6);
 assert.ok(m.remove(held.handle).ok);
 m.edit(a,{x:0});assert.ok(m.value(a.left)<m.value(frame.left),'with the rules gone the item may leave');
 // A scalar inset and the whole canvas as the container.
 const n=make(),x=n.object('b');
 assert.ok(n.add(inside(x,n.container,{inset:30})).ok);
 n.edit(x,{x:-100});near(n.value(x.left),30);
 assert.throws(()=>inside(x,n.container,{inset:{top:1}}),/inset/);
 assert.throws(()=>inside(x,n.container,{inset:'1px'}),/inset/);
});

test('inside reports impossible bounds instead of squeezing the item',()=>{
 const m=make(),{a,frame}=refs(m);
 m.add(equal(a.width,300),equal(frame.width,200));
 const before=m.snapshot;
 const refused=m.add(inside(a,frame));
 assert.equal(refused.ok,false);assert.equal(refused.category,'conflict');assert.equal(refused.reason,'infeasible');
 assert.match(refused.message,/width/);
 assert.deepEqual(m.snapshot,before);
 // Insets that leave no room are impossible too.
 const n=make(),x=n.object('b'),f=n.object('frame');
 n.add(equal(f.width,100));
 assert.equal(n.add(inside(x,f,{inset:{top:0,right:60,bottom:0,left:60}})).ok,false);
});

test('centerIn centers on one or both axes and is limited by nothing else',()=>{
 const m=make(),{a,frame}=refs(m);
 const g=m.add(centerIn(a,frame));assert.equal(g.handle.ids.length,2);
 const centered=()=>{near(m.value(a.centerX),m.value(frame.centerX));near(m.value(a.centerY),m.value(frame.centerY));};
 centered();m.edit(frame,{x:100,y:90});centered();m.edit(a,{x:10,y:10});centered();
 assert.ok(m.remove(g.handle).ok);
 const x=m.add(centerIn(a,frame,{axis:'x'}));assert.equal(x.handle.ids.length,1);
 m.edit(a,{y:30});near(m.value(a.centerX),m.value(frame.centerX));assert.notEqual(m.value(a.centerY),m.value(frame.centerY));
 const y=m.add(centerIn(a,frame,{axis:'y',strength:'strong'}));assert.equal(y.handle.ids.length,1);assert.equal(m.rules.at(-1).strength,'strong');
 assert.throws(()=>centerIn(a,frame,{axis:'z'}),/axis/);
 // centerOn stays as the two-rule shorthand.
 const p=make(),q=make();p.add(centerIn(p.object('a'),p.object('b')));q.add(recipes.centerOn(q.object('a'),q.object('b')));assert.deepEqual(p.snapshot,q.snapshot);
});

test('aspectRatio ties width to height and works from either edit',()=>{
 const m=make(),{a}=refs(m);
 const rule=aspectRatio(a,16/9);
 const added=m.add(rule);assert.ok(added.ok);
 near(m.value(a.width)/m.value(a.height),16/9);
 m.edit(a.width,320);near(m.value(a.height),180);
 m.edit(a.height,90);near(m.value(a.width),160);
 m.edit(a,{width:640});near(m.value(a.height),360);
 assert.ok(m.replace(added.handle,aspectRatio(a,1)).ok);near(m.value(a.width),m.value(a.height));
 assert.ok(m.remove(added.handle).ok===false,'the replaced handle is gone');
 const second=m.rules.at(-1).id;assert.ok(m.remove(second).ok);
 m.edit(a.width,100);assert.notEqual(m.value(a.height),100);
 assert.throws(()=>aspectRatio(a,0),/ratio/);assert.throws(()=>aspectRatio(a,-1),/ratio/);assert.throws(()=>aspectRatio(a,NaN),/ratio/);assert.throws(()=>aspectRatio(a,'1:1'),/ratio/);
 const n=make(),x=n.object('a');n.add(equal(x.width,300),equal(x.height,100));
 assert.equal(n.add(aspectRatio(x,1)).reason,'infeasible');
 assert.equal(n.add(aspectRatio(x,1,{strength:'weak'})).ok,true,'a preference may yield');
});

test('span with a fixed order is affine, keeps the order and works from both ends',()=>{
 const m=make(),{a,b,c}=refs(m),box=m.object('frame');
 const inset={top:4,right:8,bottom:4,left:8},spanX=span(box,[a,b,c],{order:'fixed',axis:'x',inset}),spanY=span(box,[a,b,c],{order:'fixed',axis:'y',inset});
 // Per axis: 2 edges + 2*(3-1) ordering rules. Fixed order is one axis at a time; add both for a box around a diagonal.
 assert.equal(spanX.length,6);assert.equal(spanY.length,6);
 m.edit(a,{x:40,y:40});m.edit(b,{x:300,y:250});m.edit(c,{x:500,y:400});
 const added=m.add(spanX,spanY);assert.ok(added.ok,added.message);
 const hold=()=>{
  near(m.value(box.left),m.value(a.left)-8);near(m.value(box.right),m.value(c.right)+8);
  near(m.value(box.top),m.value(a.top)-4);near(m.value(box.bottom),m.value(c.bottom)+4);
 };
 hold();
 m.edit(a,{x:10});hold();                 // moving an end member moves the span
 m.edit(c,{x:800});hold();
 m.edit(box.left,60);hold();              // editing the span moves the first member
 near(m.value(a.left),68);
 // The order is enforced, never assumed: b cannot leave the span by passing c.
 const leave=m.edit(b,{x:850});
 assert.ok(['adjusted','applied'].includes(leave.outcome));
 assert.ok(m.value(b.left)<=m.value(c.left)+1e-6);hold();
 assert.ok(m.remove(added.handle).ok);
 m.edit(b,{x:-5000});assert.ok(m.value(b.left)<m.value(box.left),'with the rules removed nothing holds the span');
});

test('span on one axis and its impossible bounds',()=>{
 const m=make(),{a,b,c}=refs(m),box=m.object('frame');
 const g=m.add(span(box,[a,c],{order:'fixed',axis:'x'}));assert.equal(g.handle.ids.length,2+2);
 near(m.value(box.left),m.value(a.left));
 const before=m.snapshot;
 // a must be left of c in a fixed order; forcing the opposite is refused.
 const refused=m.add(atLeast(a.left,c.left.plus(50)));
 assert.equal(refused.ok,false);assert.equal(refused.reason,'infeasible');assert.deepEqual(m.snapshot,before);
 void b;
});

test('span demands an explicit order and never assumes extrema are affine',()=>{
 const m=make(),{a,b,frame}=refs(m);
 assert.throws(()=>span(frame,[a,b]),/order/);
 assert.throws(()=>span(frame,[a,b],{}),/order/);
 assert.throws(()=>span(frame,[a,b],{order:'any'}),/order/);
 assert.throws(()=>span(frame,[a],{order:'fixed',axis:'x'}),/2–16/);
 assert.throws(()=>span(frame,[a,a],{order:'fixed',axis:'x'}),/distinct/);
 assert.throws(()=>span(frame,[a,b],{order:'fixed',axis:'z'}),/axis/);
 // 'extrema' needs the nonlinear solver; a layout cannot provide it and says so.
 assert.throws(()=>span(frame,[a,b],{order:'extrema'}),/nonlinear/);
 const edges=(left,width)=>({left,right:left+width});
 const scalars=createModel({values:{box:edges(5,65),p:edges(20,30),q:edges(5,10),r:edges(60,10)},solver:nonlinear()});
 const {box,p,q,r}=scalars.refs;
 const bounded=span(box,[p,q,r],{order:'extrema',axis:'x'});
 const added=scalars.add(bounded);assert.ok(added.ok,added.message);
 near(scalars.value(box.left),5);near(scalars.value(box.right),70);
 scalars.edit(r.right,120);near(scalars.value(box.right),120);
 scalars.edit(q.left,-10);near(scalars.value(box.left),-10);
 // Order does not matter for extrema: the smallest left edge wins wherever it is listed.
 const plain=createModel({values:{box:edges(0,10),p:edges(20,30),q:edges(5,10)}});
 assert.throws(()=>span(plain.refs.box,[plain.refs.p,plain.refs.q],{order:'extrema'}),/nonlinear/);
});

test('every new recipe is ordinary rules: group handle, undo and replace like any other',()=>{
 const m=make(),{a,b,frame}=refs(m);
 const group=m.add(adjacent(a,b,'right',{gap:8,align:'start'}),inside(a,frame),matchSize([a,b],{dimension:'height'}));
 assert.ok(group.ok);
 assert.equal(group.handle.ids.length,2+4+1);
 assert.ok(m.has(group.handle));
 m.undo();assert.equal(m.rules.length,0);m.redo();assert.equal(m.rules.length,7);
 assert.ok(m.replace(group.handle,centerIn(a,frame)).ok);
 assert.equal(m.rules.length,2);
 for(const rule of m.rules)assert.ok(['equal','share'].includes(rule.type),'only affine primitives are stored');
 assert.ok(m.transaction(t=>{t.add(aspectRatio(a,2));t.add(align([a,b],'top'));}).ok);
 assert.equal(m.rules.length,4);
});

test('recipes reject plain numbers and foreign references and take only a trailing options object',()=>{
 const m=make(),{a,b,frame}=refs(m),other=make().object('a');
 assert.throws(()=>inside({left:0,right:1,top:0,bottom:1},frame),/model-owned/);
 assert.throws(()=>adjacent(a,other,'right'),/different/);
 assert.throws(()=>matchSize([a,b],{dimension:'width'},'extra'),/extra/i);
 assert.throws(()=>aspectRatio(a,1,{ratio:2}),/options/);
 assert.throws(()=>span(frame,[a,other],{order:'fixed',axis:'x'}),/different/);
});

test('the documented recipe example runs as written',()=>{
 const layout=make(),photo=layout.object('a'),caption=layout.object('b');
 const added=layout.add(
  inside(photo,layout.container,{inset:{top:8,right:8,bottom:8,left:8}}),
  adjacent(caption,photo,'below',{gap:12,align:'start'}),
  matchSize([photo,caption],{dimension:'width'}),
  aspectRatio(photo,16/9,{strength:'strong'}),
 );
 assert.ok(added.ok,added.message);
 assert.equal(added.handle.ids.length,4+2+1+1);
 near(layout.value(caption.top),layout.value(photo.bottom)+12);
 near(layout.value(caption.left),layout.value(photo.left));
 near(layout.value(photo.width),layout.value(caption.width));
 near(layout.value(photo.width)/layout.value(photo.height),16/9);
 assert.ok(layout.remove(added.handle).ok);
});
