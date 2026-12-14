import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,equal,atMost,share} from '../model/index.mjs';

const stage=()=>createLayout({bounds:{width:600,height:400},objects:{
 a:{x:100,y:100,width:200,height:100},
 b:{x:400,y:100,width:120,height:100}
}});
const near=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<1e-6,`${message??''} ${actual} != ${expected}`);
const box=(l,id='a')=>l.values[id];
const right=l=>box(l).x+box(l).width,bottom=l=>box(l).y+box(l).height;

test('without an intent a left-edge edit moves the object; with preserve right it resizes from the left',()=>{
 const plain=stage();
 plain.edit('a',{x:60});
 near(box(plain).x,60);near(box(plain).width,200);near(right(plain),260);
 const anchored=stage(),answer=anchored.edit('a',{x:60},{preserve:'right'});
 assert.equal(answer.ok,true);
 near(box(anchored).x,60);near(box(anchored).width,240);near(right(anchored),300);
 assert.deepEqual(answer.intent,[{path:'a.right',preferred:300,accepted:answer.intent[0].accepted,honored:true}]);
 near(answer.intent[0].accepted,300);
});

test('each edge keeps its opposite edge; corners and centered resizes keep the right invariants',()=>{
 const cases=[
  ['left edge',{x:60},'right',l=>{near(right(l),300);near(box(l).x,60);near(box(l).y,100);near(box(l).height,100);}],
  ['right edge',{width:260},'left',l=>{near(box(l).x,100);near(right(l),360);}],
  ['top edge',{y:60},'bottom',l=>{near(bottom(l),200);near(box(l).height,140);near(box(l).x,100);}],
  ['bottom edge',{height:160},'top',l=>{near(box(l).y,100);near(bottom(l),260);}],
  ['top-left corner',{x:60,y:70},['right','bottom'],l=>{near(right(l),300);near(bottom(l),200);near(box(l).width,240);near(box(l).height,130);}],
  ['bottom-right corner',{width:250,height:150},['left','top'],l=>{near(box(l).x,100);near(box(l).y,100);near(right(l),350);near(bottom(l),250);}],
  ['centered horizontally',{width:300},'centerX',l=>{near(box(l).x+box(l).width/2,200);near(box(l).x,50);near(box(l).y,100);}],
  ['centered both ways',{width:300,height:200},['centerX','centerY'],l=>{near(box(l).x,50);near(box(l).y,50);near(box(l).width,300);near(box(l).height,200);}],
  ['move keeping size',{x:150,y:120},['width','height'],l=>{near(box(l).width,200);near(box(l).height,100);near(box(l).x,150);}]
 ];
 for(const [name,patch,preserve,check] of cases){
  const l=stage(),answer=l.edit('a',patch,{preserve});
  assert.equal(answer.ok,true,name);
  assert.ok(answer.intent.length>=1&&answer.intent.every(i=>i.honored),name);
  check(l);
 }
});

test('the same semantics apply in simulate, direct edits and gestures',()=>{
 const options={preserve:['right','bottom']},patch={x:60,y:70};
 const direct=stage();direct.edit('a',patch,options);
 const simulated=stage(),trial=simulated.simulate(m=>m.edit('a',patch,options));
 assert.deepEqual(trial.values,direct.values);
 assert.deepEqual(simulated.snapshot,stage().snapshot);
 const gesture=stage(),g=gesture.beginEdit('a',options);
 const update=g.update(patch);
 assert.deepEqual(update.values,direct.values);
 assert.equal(g.commit().ok,true);
 assert.deepEqual(gesture.values,direct.values);
 const committed=stage();
 committed.transaction(m=>m.edit('a',patch,options));
 assert.deepEqual(committed.values,direct.values);
 const viaTarget=stage();viaTarget.edit(viaTarget.refs.a.left,60,{preserve:'right'});
 near(right(viaTarget),300);near(box(viaTarget).x,60);
 const viaPath=stage();viaPath.edit('a.x',60,{preserve:'right'});
 near(right(viaPath),300);
});

test('gestures keep anchors from the gesture start, accept per-update overrides, and stay stable',()=>{
 const l=stage(),g=l.beginEdit('a',{preserve:'right'});
 g.update({x:80});near(right(l),300);
 g.update({x:40});near(right(l),300);near(box(l).width,260);
 g.update({x:120});near(right(l),300);near(box(l).width,180);
 // The override replaces the gesture options for that update only.
 const moved=g.update({x:50},{preserve:[]});
 assert.equal(moved.intent,undefined);
 assert.notEqual(Math.round(right(l)),300);
 g.update({x:70});near(right(l),300);
 g.commit();
 near(box(l).x,70);near(right(l),300);
 assert.throws(()=>l.beginEdit('a',{preserve:'middle'}),TypeError);
 assert.throws(()=>l.beginEdit('a',{preserve:'left',sticky:true}),TypeError);
 assert.equal(l.canUndo,true);
});

test('required rules and stage limits override the preference, with a documented fallback',()=>{
 const l=stage();
 l.add(atMost(l.refs.a.width,220,{name:'Narrow'}));
 const wall=l.edit('a',{x:60},{preserve:'right'});
 assert.equal(wall.ok,true);
 near(box(l).width,220);near(right(l),280);
 assert.equal(wall.intent[0].honored,false);near(wall.intent[0].preferred,300);near(wall.intent[0].accepted,280);
 // A stage limit: the inset stops a left drag, and the right edge still holds.
 const edge=stage(),stopped=edge.edit('a',{x:-300},{preserve:'right'});
 near(box(edge).x,16);near(right(edge),300);assert.equal(stopped.outcome,'adjusted');assert.equal(stopped.intent[0].honored,true);
 // Centered growth is cut off by the stage; the center cannot hold, so it reports honored:false.
 const big=stage(),grown=big.edit('a',{width:900},{preserve:'centerX'});
 assert.equal(grown.outcome,'adjusted');
 near(box(big).x,16);near(box(big).width,568);
 assert.equal(grown.intent[0].honored,false);near(grown.intent[0].preferred,200);near(grown.intent[0].accepted,300);
});

test('precedence: required rules, then the edit targets, then strong rules, intent, medium and weak rules, then stays',()=>{
 // The edit target wins over the intent.
 const direct=stage();direct.edit('a',{x:60,width:200},{preserve:'right'});
 near(box(direct).x,60);near(box(direct).width,200);near(right(direct),260);
 // An explicit strong rule beats the intent.
 const strong=stage();strong.add(equal(strong.refs.a.width,200,{strength:'strong'}));
 const held=strong.edit('a',{x:60},{preserve:'right'});
 near(box(strong).width,200);assert.equal(held.intent[0].honored,false);
 // Medium and weak rules lose to the intent for the duration of the edit, then apply again to later edits.
 for(const strength of ['medium','weak']){
  const soft=stage();soft.add(equal(soft.refs.a.width,200,{strength}));
  soft.edit('a',{x:60},{preserve:'right'});
  near(box(soft).width,240,strength);near(right(soft),300,strength);
  soft.edit('a',{x:80});
  near(box(soft).width,200,strength+' returns');
 }
 // The intent also beats the size and position stays of other objects.
 const l=stage();l.add(share([l.refs.a.top,l.refs.b.top]));
 l.edit('a',{y:60},{preserve:'bottom'});
 near(bottom(l),200);near(box(l,'b').y,60);
});

test('aspect and axis options',()=>{
 const l=stage();
 const grown=l.edit('a',{width:300},{aspect:true});
 near(box(l).width,300);near(box(l).height,150);assert.equal(grown.intent[0].path,'a.aspect');near(grown.intent[0].preferred,2);
 const square=stage();square.edit('a',{height:120},{aspect:1,preserve:'left'});
 near(box(square).width,120);near(box(square).x,100);
 const locked=stage(),equivalent=stage();
 const one=locked.edit('a',{x:60},{axis:'x'}),two=equivalent.edit('a',{x:60},{preserve:['top','height']});
 assert.deepEqual(locked.values,equivalent.values);assert.deepEqual(one.intent.map(i=>i.path).sort(),two.intent.map(i=>i.path).sort());
 const vertical=stage();vertical.edit('a',{y:50},{axis:'y'});
 near(box(vertical).x,100);near(box(vertical).width,200);
 for(const bad of [{aspect:0},{aspect:'wide'},{axis:'z'},{preserve:['left','left','nope']},{preserve:5},{unknown:true}]){
  const answer=stage().edit('a',{x:60},bad);
  assert.equal(answer.ok,false,JSON.stringify(bad));assert.equal(answer.reason,'invalid-input');
 }
 const canvas=stage();
 assert.equal(canvas.edit(canvas.container.width,500,{preserve:'left'}).reason,'invalid-input');
});

test('temporary preferences never reach snapshots, history or later edits',()=>{
 const rules=snapshot=>JSON.stringify(snapshot.rules);
 const l=stage(),baseline=rules(l.snapshot),state=JSON.stringify(l.snapshot);
 // simulate leaves everything alone
 l.simulate(m=>m.edit('a',{x:60},{preserve:'right'}));
 assert.equal(JSON.stringify(l.snapshot),state);
 // direct edit
 l.edit('a',{x:60},{preserve:'right'});
 assert.equal(rules(l.snapshot),baseline);assert.deepEqual(l.rules,[]);
 assert.equal(l.explain('a.right').requested,null);
 // the next edit does not inherit the modifier
 l.edit('a',{x:90});
 near(box(l).x,90);near(box(l).width,240);near(right(l),330);
 // gesture: commit
 const commit=l.beginEdit('a',{preserve:'right'});commit.update({x:70});
 assert.equal(rules(l.snapshot),baseline);commit.commit();
 assert.equal(rules(l.snapshot),baseline);
 l.edit('a',{x:100});near(right(l),360);
 // gesture: cancel and disposal
 const keep=JSON.stringify(l.snapshot);
 const cancelled=l.beginEdit('a',{preserve:'right',aspect:true});cancelled.update({x:30});cancelled.cancel();
 assert.equal(JSON.stringify(l.snapshot),keep);
 {using disposed=l.beginEdit('a',{preserve:'right'});disposed.update({x:30});}
 assert.equal(JSON.stringify(l.snapshot),keep);
 l.edit('a',{x:50});near(box(l).width,260);
 // rejection: an invalid option, and a conflicting rule added after an intent edit
 const before=JSON.stringify(l.snapshot);
 assert.equal(l.edit('a',{x:30},{preserve:'nope'}).ok,false);
 assert.equal(JSON.stringify(l.snapshot),before);
 assert.equal(l.add(equal(l.refs.a.width,100),equal(l.refs.a.width,300)).ok,false);
 assert.equal(JSON.stringify(l.snapshot),before);
 // undo restores the state before the edit, not a modified rule set
 l.undo();assert.equal(rules(l.snapshot),baseline);
 // disabling or restoring never sees temporary rows
 const saved=createLayout.from(JSON.parse(JSON.stringify(l.snapshot)));
 assert.deepEqual(saved.rules,[]);
});
