import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createLabelPlacer,createLabelSolver,checkPlacements,createScene,applyPlan} from '../extensions/ecmanim.mjs';

const path=new URL('./fixtures/ecmanim-labels.json',import.meta.url);
const fixture=JSON.parse(readFileSync(path,'utf8'));
const R=(x,y,width,height)=>({x,y,width,height});
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const round=v=>typeof v==='number'?Math.round(v*1e6)/1e6:Array.isArray(v)?v.map(round):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,round(x)])):v;
const labels=()=>fixture.labels.map(({text,...l})=>({...l,text:undefined,label:text}));
const make=(extra={})=>createLabelPlacer({frame:fixture.frame,safe:fixture.safe,...fixture.options,labels:fixture.labels.map(({id,rect,anchor})=>({id,rect,anchor})),...extra});
const summary=r=>({ok:r.ok,...(r.ok?{}:{reason:r.reason,category:r.category,conflictRules:(r.detail?.conflict?.rules??[]).map(x=>x.name).sort()}),retained:r.retained,
 overlapsBefore:r.overlaps?.before,overlapsAfter:r.overlaps?.after,totalDisplacement:r.displacement?.total,
 rects:Object.fromEntries(Object.entries(r.rects).map(([id,rc])=>[id,[rc.x,rc.y]]))});

test('the #209 demo: ordered labels, a middle pin, and a contradictory pin that is rejected with the previous placement kept',()=>{
 const placer=make(),recorded={};
 let result=placer.place();
 recorded.ordered=summary(result);
 assert.ok(result.ok,result.message);
 assert.deepEqual(result.overlaps.before,[['Text#21','Text#22'],['Text#21','Text#23'],['Text#22','Text#23']]);
 assert.deepEqual(result.overlaps.after,[]);
 const ys=['Text#21','Text#22','Text#23'].map(id=>result.rects[id].y);
 assert.ok(ys[0]>ys[1]&&ys[1]>ys[2],'anchor order is kept: highest anchor on top');
 for(let i=0;i<2;i++)assert.ok(ys[i]-(ys[i+1]+.4)>=.12-1e-6,'gap is respected');
 for(const id of ['Text#21','Text#22','Text#23'])near(result.rects[id].width,fixture.labels.find(l=>l.id===id).rect.width,1e-9);
 const ordered=result.placements.map(p=>p.id);assert.deepEqual(ordered,['Text#21','Text#22','Text#23']);

 result=placer.pin('Text#22',fixture.steps[1].pin.at);
 recorded['pin-middle']=summary(result);
 assert.ok(result.ok,result.message);
 near(result.rects['Text#22'].y,.35);near(result.rects['Text#22'].x,3.15);
 assert.deepEqual(result.overlaps.after,[]);
 const afterPin=placer.rects;

 result=placer.pin('Text#23',fixture.steps[2].pin.at);
 recorded['contradictory-pin']=summary(result);
 assert.equal(result.ok,false);assert.equal(result.reason,'infeasible');assert.equal(result.category,'conflict');
 assert.equal(result.retained,true);assert.deepEqual(result.rects,afterPin);assert.deepEqual(placer.rects,afterPin);
 const names=result.detail.conflict.rules.map(r=>r.name);
 assert.ok(names.includes('pin:Text#22')&&names.includes('pin:Text#23'),names.join());
 assert.ok(names.some(n=>n.startsWith('order:')),names.join());
 assert.equal(result.detail.conflict.minimal,true);
 // the rejected pin did not stay: releasing the good one and placing again works
 assert.ok(placer.release('Text#22').ok);

 if(process.env.UPDATE_FIXTURE){fixture.expected=round(recorded);writeFileSync(path,JSON.stringify(fixture,null,1)+'\n');}
 else assert.deepEqual(JSON.parse(JSON.stringify(round(recorded))),fixture.expected,'run with UPDATE_FIXTURE=1 to re-record after an intended change');
});

test('compare native, greedy and constrained placement on the fixture',()=>{
 const metrics=strategy=>{const r=make({strategy}).place();return {r,overlaps:r.overlaps.after.length,disp:r.displacement.total};};
 const native=metrics('native'),greedy=metrics('greedy'),best=metrics('optimal');
 assert.equal(native.overlaps,3);assert.equal(native.disp,0);
 assert.equal(greedy.overlaps,0);assert.equal(best.overlaps,0);
 // The greedy push-down keeps the first label at its anchor and moves the rest away; the optimum splits the move.
 assert.ok(best.r.score.movement<=greedy.r.score.movement+1e-6,`${best.r.score.movement} vs ${greedy.r.score.movement}`);
 assert.ok(best.r.score.movement<greedy.r.score.movement-1e-3,'greedy is strictly worse here');
});

test('equal anchors keep input order and stack without overlap',()=>{
 const same=['a','b','c'].map(id=>({id,rect:R(1,0,1.5,.4),anchor:{x:0,y:0}}));
 const placer=createLabelPlacer({frame:fixture.frame,gap:.1,labels:same});
 const r=placer.place();
 assert.ok(r.ok);assert.deepEqual(r.overlaps.after,[]);
 const ys=['a','b','c'].map(id=>r.rects[id].y);assert.ok(ys[0]>ys[1]&&ys[1]>ys[2]);
 near((ys[0]+.2+ys[2]+.2)/2,0,1e-6);
});

test('reversed order: the anchor order flips and so do the labels; a fixed order can override the anchors',()=>{
 const a={id:'a',rect:R(1,0,1.5,.4),anchor:{x:0,y:1}},b={id:'b',rect:R(1,0,1.5,.4),anchor:{x:0,y:.9}};
 const auto=createLabelPlacer({frame:fixture.frame,gap:.1,labels:[a,b]}).place();
 assert.ok(auto.rects.a.y>auto.rects.b.y);
 const flipped=createLabelPlacer({frame:fixture.frame,gap:.1,labels:[{...a,anchor:{x:0,y:.9}},{...b,anchor:{x:0,y:1}}]}).place();
 assert.ok(flipped.rects.b.y>flipped.rects.a.y);
 const fixed=createLabelPlacer({frame:fixture.frame,gap:.1,order:'fixed',labels:[b,a]});
 assert.ok(fixed.place().rects.b.y>fixed.rects.a.y,'fixed order follows the list: b first (top)');
 const reordered=fixed.reorder(['a','b']);
 assert.ok(reordered.ok);assert.ok(reordered.rects.a.y>reordered.rects.b.y);
 assert.equal(fixed.reorder(['a']).reason,'invalid-input');
 assert.equal(createLabelPlacer({frame:fixture.frame,labels:[a,b]}).reorder(['b','a']).reason,'invalid-input');
});

test('safe frame edges: labels near the edge stay inside and keep their size',()=>{
 const safe=fixture.safe;
 const near_top=['a','b','c'].map((id,i)=>({id,rect:R(3,3.3-i*.1,1.5,.4),anchor:{x:2.8,y:3.5-i*.1}}));
 const r=createLabelPlacer({frame:fixture.frame,safe,gap:.1,labels:near_top}).place();
 assert.ok(r.ok,r.message);
 for(const p of r.placements){assert.ok(p.rect.y+p.rect.height<=safe.y+safe.height+1e-6);near(p.rect.height,.4);}
 const cramped=['a','b','c'].map((id,i)=>({id,rect:R(3,0,1.5,3),anchor:{x:2.8,y:i}}));
 const none=createLabelPlacer({frame:fixture.frame,safe:R(-1,-3.5,10,7),gap:.5,labels:cramped}).place();
 assert.equal(none.ok,false);assert.equal(none.reason,'infeasible');assert.ok(none.detail.conflict.bounds.length>=1);
});

test('membership changes recompute and a failed change leaves the state alone',()=>{
 const placer=make();placer.place();
 const before=placer.rects;
 const added=placer.insert({id:'Text#24',rect:R(3.15,.55,1.5,.4),anchor:{x:3,y:.75}});
 assert.ok(added.ok);assert.equal(added.placements.length,4);assert.deepEqual(added.overlaps.after,[]);
 assert.ok(added.rects['Text#24'].y>added.rects['Text#21'].y);
 assert.equal(placer.insert({id:'Text#24',rect:R(0,0,1,1),anchor:{x:0,y:0}}).reason,'duplicate-id');
 const removed=placer.remove('Text#24');
 assert.ok(removed.ok);assert.equal(removed.placements.length,3);
 for(const id of Object.keys(before))near(removed.rects[id].y,before[id].y,1e-5);
 assert.equal(placer.remove('nope').reason,'unknown-id');
 const moved=placer.update('Text#21',{anchor:{x:3,y:-.1}});
 assert.ok(moved.ok);assert.ok(moved.rects['Text#21'].y<moved.rects['Text#22'].y,'moving an anchor re-sorts the order');
 assert.equal(placer.update('Text#21',{color:'red'}).reason,'invalid-input');
});

test('leaders: attach after solving, show, hide, remove, and report crossings instead of hiding them',()=>{
 const placer=make();
 const r=placer.place();
 assert.equal(r.leaders.length,3);
 for(const l of r.leaders){assert.equal(l.visible,true);assert.ok(l.length>0);}
 const label=r.rects['Text#21'],to=r.leaders[0].to;
 assert.ok(to.x>=label.x-1e-9&&to.x<=label.x+label.width+1e-9&&to.y>=label.y-1e-9&&to.y<=label.y+label.height+1e-9);
 assert.deepEqual(r.crossings,[]);
 const hidden=placer.hideLeader('Text#22');assert.equal(hidden.leaders.find(l=>l.id==='Text#22').visible,false);assert.equal(hidden.leaders.find(l=>l.id==='Text#22').reason,'hidden');
 const shown=placer.showLeader('Text#22');assert.equal(shown.leaders.find(l=>l.id==='Text#22').visible,true);
 const gone=placer.removeLeader('Text#22');assert.equal(gone.leaders.some(l=>l.id==='Text#22'),false);
 assert.equal(createLabelPlacer({frame:fixture.frame,leaders:false,labels:fixture.labels}).place().leaders.length,0);
 assert.equal(createLabelPlacer({frame:fixture.frame,leaders:false,labels:fixture.labels}).hideLeader('Text#21').reason,'invalid-input');
});

test('a leader drawn through another label is reported as a crossing and weighed in the score',()=>{
 // Two anchors on opposite sides of each other's label force leaders across: labels on the same column, anchors far left.
 const tight=[{id:'top',rect:R(2,1,1.5,.4),anchor:{x:-3,y:-1}},{id:'bottom',rect:R(2,-1,1.5,.4),anchor:{x:-3,y:1}}];
 const r=createLabelPlacer({frame:fixture.frame,gap:.1,order:'fixed',labels:tight,sides:['right']}).place();
 assert.ok(r.ok);
 assert.ok(r.crossings.some(c=>c.kind==='leader-leader'),'the two leaders cross');
 assert.ok(r.unavoidable.length>=1);assert.match(r.note,/not an affine guarantee/);
 assert.ok(r.score.crossings>=1);
});

test('several sides are candidates: the cheapest assignment wins and the tradeoffs are visible',()=>{
 const items=['a','b','c','d'].map((id,i)=>({id,rect:R(2,0,1.5,.4),anchor:{x:0,y:.05*i}}));
 const both=createLabelPlacer({frame:fixture.frame,gap:.1,sides:['right','left'],labels:items}).place();
 const one=createLabelPlacer({frame:fixture.frame,gap:.1,sides:['right'],labels:items}).place();
 assert.ok(both.ok&&one.ok);
 assert.ok(both.candidates.length>1);assert.ok(both.candidates.every(c=>c.ok));
 assert.ok(both.score.total<=one.score.total+1e-9,'more sides never score worse');
 assert.ok(new Set(both.placements.map(p=>p.side)).size===2,'splitting across both sides is cheaper here');
 assert.deepEqual(both.overlaps.after,[]);
 const keys=Object.keys(both.score);for(const k of ['movement','previous','leaderLength','crossings','sideChanges','total'])assert.ok(keys.includes(k),k);
});

test('obstacles integrate the collision search; flexible order drops the order rules',()=>{
 const items=[{id:'a',rect:R(2,0,1.5,.4),anchor:{x:1,y:0}},{id:'b',rect:R(2,.1,1.5,.4),anchor:{x:1,y:.1}}];
 const obstacle={id:'ink',rect:R(1.2,-.5,2.5,.55)};
 const r=createLabelPlacer({frame:fixture.frame,gap:.1,labels:items,obstacles:[obstacle]}).place();
 assert.ok(r.ok,r.message);
 for(const p of r.placements)assert.equal(checkPlacements({frame:fixture.frame,items:[{id:p.id,rect:p.from}],obstacles:[obstacle],clearance:.1},{[p.id]:p.rect}).ok,true);
 const flexible=createLabelPlacer({frame:fixture.frame,gap:.1,order:'flexible',labels:items}).place();
 assert.ok(flexible.ok);assert.deepEqual(flexible.overlaps.after,[]);
});

test('placer failures are results, not throws, and bad options throw immediately',()=>{
 assert.throws(()=>createLabelPlacer({frame:fixture.frame,order:'random'}),/order accepts/);
 assert.throws(()=>createLabelPlacer({frame:fixture.frame,sides:[]}),/sides/);
 assert.equal(createLabelPlacer({frame:fixture.frame,labels:[]}).place().placements.length,0);
 const placer=make();
 assert.equal(placer.pin('nope',{x:0}).reason,'unknown-id');
 assert.equal(placer.pin('Text#21',{middle:1}).reason,'invalid-input');
 assert.equal(placer.release('Text#21').reason,'invalid-input');
 assert.equal(placer.insert({id:'x',rect:R(0,0,1,1)}).reason,'invalid-input');
});

test('the label solver plugs into ecmanim placement problems and its plan applies atomically',()=>{
 const anchors={'Text#21':{x:3,y:.6},'Text#22':{x:3,y:.45},'Text#23':{x:3,y:.3}};
 const solver=createLabelSolver({anchors,gap:.12,offset:.15});
 assert.match(solver.fingerprint,/constrain-labels/);
 const items=fixture.labels.map(l=>({id:l.id,name:'Text',rect:l.rect,movable:true})).concat([{id:'Axis#1',name:'Line',rect:R(-5,-3.2,9,.05),movable:false}]);
 const out=solver({version:1,stamp:{},space:{name:'camera',units:'scene',origin:'center',yAxis:'up'},frame:fixture.frame,safe:null,items});
 assert.ok(out.ok,out.message);assert.equal(out.placements.length,3);
 const rects=Object.fromEntries(out.placements.map(p=>[p.id,p.rect]));
 assert.equal(checkPlacements({frame:fixture.frame,items,itemGap:.12},rects).ok,true);
 const fail=createLabelSolver({anchors,gap:.12})({frame:fixture.frame,safe:R(3,0,1,1),items});
 assert.equal(fail.ok,false);assert.equal(typeof fail.reason,'string');
 // apply through a plain io object, all or nothing
 const scene=createScene({frame:fixture.frame,items:items.map(i=>({...i}))});
 for(const [id,r] of Object.entries(rects))scene.add(scene.pinRules(id,{x:r.x,y:r.y}));
 const world=new Map(items.map(i=>[i.id,{...i.rect}]));
 const done=applyPlan(scene.plan(),{measure:id=>world.get(id),write:(id,rect)=>world.set(id,rect)});
 assert.ok(done.ok);for(const [id,r] of Object.entries(rects)){near(world.get(id).x,r.x);near(world.get(id).y,r.y);}
});

test('visible text versus a rendered line: a leader that has to cross another label is reported with both ids',()=>{
 const placer=createLabelPlacer({frame:fixture.frame,gap:.1,order:'flexible',labels:[
  {id:'big',rect:R(0,0,3,1),anchor:{x:5,y:3}},
  {id:'small',rect:R(1.2,.3,1,.3),anchor:{x:1.5,y:.5}}]});
 assert.ok(placer.pin('big',{x:0,y:0}).ok);
 const r=placer.place();
 assert.ok(r.ok,r.message);
 assert.ok(r.crossings.some(c=>c.kind==='leader-label'&&c.ids[0]==='small'&&c.ids[1]==='big'),JSON.stringify(r.crossings));
 assert.ok(r.unavoidable.length>=1);
});
