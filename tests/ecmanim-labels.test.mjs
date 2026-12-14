import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createLabelPlacer,createLabelSolver,createTopLeftSolver,checkPlacements,createScene,applyPlan} from '../extensions/ecmanim.mjs';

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
 assert.equal(placer.remove('nope').reason,'unknown-target');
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
 assert.equal(placer.pin('nope',{x:0}).reason,'unknown-target');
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

const FRAME2={x:-7.111,y:-4,width:14.222,height:8};
const lab=(id,x,y,ax,ay,w=1.5)=>({id,rect:R(x,y,w,.4),anchor:{x:ax,y:ay}});
const trio=()=>[lab('A',3.1,.4,3,.6),lab('B',3.1,.3,3,.5),lab('C',3.1,.2,3,.4)];

test('greedy never moves a pinned label and honours every pin key; a pin it cannot honour rejects',()=>{
 const p=createLabelPlacer({frame:FRAME2,gap:.1,strategy:'greedy',labels:trio()});
 p.place();
 const a=p.pin('B',{x:3.1,y:.35});
 assert.ok(a.ok,a.message);near(a.rects.B.y,.35);near(a.rects.B.x,3.1);
 const top=p.pin('C',{top:2});
 assert.ok(top.ok,top.message);near(top.rects.C.y+.4,2);
 const centered=p.pin('A',{centerX:-2,centerY:-1});
 assert.ok(centered.ok,centered.message);near(centered.rects.A.x+.75,-2);near(centered.rects.A.y+.2,-1);
 const out=p.pin('A',{x:100,y:0});
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');assert.equal(out.category,'conflict');assert.equal(out.retained,true);
 // pins on top of each other in greedy are rejected, never reported ok
 const q=createLabelPlacer({frame:FRAME2,gap:.1,strategy:'greedy',labels:trio()});
 q.place();q.pin('A',{x:3.1,y:.4});
 const clash=q.pin('B',{x:3.1,y:.45});
 assert.equal(clash.ok,false);assert.equal(clash.reason,'infeasible');assert.deepEqual(clash.detail.conflict.rules.map(r=>r.name),['pin:B','pin:A']);
 // the rejected pin left the accepted placement alone: the pinned label did not move
 near(q.rects.A.y,.4);near(q.rects.A.x,3.1);
 const free=q.pin('C',{x:3.1,y:1});
 assert.ok(free.ok,free.message);near(free.rects.A.y,.4);near(free.rects.C.y,1);
});

test('a truncated candidate list is never called optimal',()=>{
 const make2=max=>createLabelPlacer({frame:FRAME2,gap:.1,sides:['right','left','above','below'],maxCandidates:max,labels:[lab('A',3.1,.4,3,.6),lab('B',3.1,.3,3,.5)]});
 const cut=make2(2).place();
 assert.ok(cut.ok);assert.equal(cut.truncated,true);assert.equal(cut.optimal,false);
 const all=make2(64).place();
 assert.equal(all.truncated,false);assert.equal(all.optimal,true);
});

test('place and its mutations return planned, not applied: nothing was written to a scene',()=>{
 const p=createLabelPlacer({frame:FRAME2,gap:.1,labels:trio()});
 assert.equal(p.place().outcome,'planned');
 assert.equal(p.place().outcome,'unchanged');
});

test('a leader that runs through an obstacle is reported as a crossing',()=>{
 const p=createLabelPlacer({frame:FRAME2,gap:.1,offset:2,leaders:{minLength:0},obstacles:[{id:'bar',rect:R(3.3,-1,.2,3)}],labels:[lab('A',6,0,3,.5,1)]});
 const r=p.place();
 assert.ok(r.ok);
 assert.ok(r.crossings.some(c=>c.kind==='leader-obstacle'&&c.ids[0]==='A'&&c.ids[1]==='bar'),JSON.stringify(r.crossings));
});

test('pins can be given up front, to createLabelPlacer and to createLabelSolver, in the problem space',()=>{
 const placer=createLabelPlacer({frame:FRAME2,gap:.1,labels:trio(),pins:{B:{x:3.1,y:.35}}});
 const r=placer.place();assert.ok(r.ok);near(r.rects.B.y,.35);assert.equal(r.placements.find(p=>p.id==='B').pinned,true);
  assert.throws(()=>createLabelPlacer({frame:FRAME2,labels:trio(),pins:{Z:{x:0}}}),e=>e.reason==='unknown-target');
 const CAM={name:'camera',units:'scene',origin:'center',yAxis:'up'};
 const problem={version:1,space:CAM,frame:FRAME2,safe:null,items:trio().map(l=>({id:l.id,name:l.id,rect:l.rect,movable:true}))};
 const anchors=Object.fromEntries(trio().map(l=>[l.id,l.anchor]));
 const solved=createLabelSolver({anchors,gap:.1,pins:{B:{x:3.1,y:.35}}})(problem);
 assert.ok(solved.ok,solved.message);near(solved.placements.find(x=>x.id==='B').rect.y,.35);
 // a contradictory pin through the solver slot is a conflict with the clashing rules, not a silent drop
 const clash=createLabelSolver({anchors,gap:.1,pins:{B:{x:3.1,y:.35},C:{x:3.1,y:.35}}})(problem);
 assert.equal(clash.ok,false);assert.equal(clash.reason,'infeasible');assert.equal(clash.category,'conflict');
 assert.ok(clash.detail.conflict.rules.some(r=>r.name==='pin:B')&&clash.detail.conflict.rules.some(r=>r.name==='pin:C'));
});

test('label and placement solvers always carry a fingerprint derived from their options; function sources count, the word fn never appears alone',()=>{
 const a=createLabelSolver({anchors:id=>({x:3,y:id.length}),gap:.1}),b=createLabelSolver({anchors:id=>({x:3,y:id.length+1}),gap:.1});
 assert.equal(typeof a.fingerprint,'string');
 assert.match(a.fingerprint,/^constrain-labels:/);assert.doesNotMatch(a.fingerprint,/"anchors":"fn"/);
 assert.notEqual(a.fingerprint,b.fingerprint);
 assert.equal(createLabelSolver({gap:.1}).fingerprint,createLabelSolver({gap:.1}).fingerprint);
 assert.notEqual(createLabelSolver({gap:.1}).fingerprint,createLabelSolver({gap:.2}).fingerprint);
 assert.notEqual(createLabelSolver({anchors:{A:{x:1,y:1}}}).fingerprint,createLabelSolver({anchors:{A:{x:1,y:2}}}).fingerprint);
 assert.notEqual(createLabelSolver({gap:.1,pins:{A:{x:1}}}).fingerprint,createLabelSolver({gap:.1,pins:{A:{x:2}}}).fingerprint);
 assert.equal(createLabelSolver({anchors:id=>id,fingerprint:'mine'}).fingerprint,'mine');
 assert.equal(typeof createTopLeftSolver().fingerprint,'string');
 assert.notEqual(createTopLeftSolver({gap:.1}).fingerprint,createTopLeftSolver({gap:.2}).fingerprint);
});

// The shape ecmanim's adaptTopLeftSolver gives a solver: container, safe, items and rules in top-left, Y-down terms.
const TL=(items,rules={},extra={})=>({version:1,container:{width:14.222,height:8},safe:null,items,rules:{pins:{},anchors:{},...rules},...extra});
const tl=(id,x,y,w=2,h=.4,movable=true)=>({id,name:id,rect:R(x,y,w,h),movable});
const apart=(a,b,gap)=>b.y-(a.y+a.height)>=gap-1e-6||a.y-(b.y+b.height)>=gap-1e-6;

test('createTopLeftSolver: gap, anchors and the safe region, in the top-left Y-down space ecmanim hands over',()=>{
 const solve=createTopLeftSolver();
 const items=[tl('N',10,2.34),tl('E',10,2.53),tl('S',10,2.7)];
 const out=solve(TL(items,{gap:.1,anchors:{N:{x:10,y:2.4},E:{x:10,y:2.7},S:{x:10,y:2.9}}},{safe:R(.4,.4,13.4,7.2)}));
 assert.ok(out.ok,out.message);
 assert.deepEqual(out.placements.map(p=>p.id),['N','E','S']);
 const [n,e,s]=out.placements.map(p=>p.rect);
 assert.ok(n.y<e.y&&e.y<s.y,'anchor order is kept: smaller y (higher on screen) first');
 assert.ok(apart(n,e,.1)&&apart(e,s,.1),'the gap holds');
 for(const r of [n,e,s]){near(r.x,10);near(r.height,.4);assert.ok(r.y>=.4-1e-6&&r.y+r.height<=7.6+1e-6);}
 // sizes and x are untouched, the vertical center aims at the anchor
 near(n.width,2);
 // idempotent: feeding the answer back changes nothing
 const again=solve(TL(out.placements.map(p=>tl(p.id,p.rect.x,p.rect.y)),{gap:.1,anchors:{N:{x:10,y:2.4},E:{x:10,y:2.7},S:{x:10,y:2.9}}},{safe:R(.4,.4,13.4,7.2)}));
 again.placements.forEach((p,i)=>{near(p.rect.y,out.placements[i].rect.y,1e-5);});
});

test('createTopLeftSolver: pins are top-left corners and hold exactly; contradictory pins are a conflict that names them',()=>{
 const solve=createTopLeftSolver();
 const items=[tl('N',10,2.34),tl('E',10,2.53),tl('S',10,2.7)];
 const pinned=solve(TL(items,{gap:.1,pins:{E:{x:10,y:2.53}},anchors:{N:{x:10,y:2.5},E:{x:10,y:2.7},S:{x:10,y:2.8}}}));
 assert.ok(pinned.ok,pinned.message);
 const rect=id=>pinned.placements.find(p=>p.id===id).rect;
 near(rect('E').x,10,1e-9);near(rect('E').y,2.53,1e-9);
 assert.ok(rect('N').y+rect('N').height<=2.53-.1+1e-6,'N moves above the pin');assert.ok(rect('S').y>=2.53+.4+.1-1e-6,'S moves below the pin');
 const clash=solve(TL(items,{gap:.1,pins:{E:{x:10,y:2.53},S:{x:10,y:2.53}},anchors:{N:{x:10,y:2.5}}}));
 assert.equal(clash.ok,false);assert.equal(clash.reason,'infeasible');assert.equal(clash.category,'conflict');
 assert.ok(['pin:E','pin:S'].every(n=>clash.detail.conflict.rules.some(r=>r.name===n)),'the clashing pins are named');
 // a pin on a fixed item or an unknown id is named
 assert.equal(solve(TL([tl('A',1,1),tl('F',5,5,2,1,false)],{pins:{F:{x:5,y:5}}})).reason,'unknown-target');
 assert.equal(solve(TL([tl('A',1,1)],{pins:{Z:{x:5,y:5}}})).reason,'unknown-target');
 assert.equal(solve(TL([tl('A',1,1)],{pins:{A:{x:'5',y:5}}})).reason,'invalid-input');
 // a pin outside the safe region is infeasible
 assert.equal(solve(TL([tl('A',1,1)],{pins:{A:{x:30,y:1}}})).reason,'infeasible');
});

test('createTopLeftSolver: without anchors items move only as far as a collision needs; fixed items are obstacles; the gap rule is read from the problem',()=>{
 const solve=createTopLeftSolver();
 const far=solve(TL([tl('A',1,1),tl('B',6,4)],{gap:.1}));
 assert.ok(far.ok);near(far.placements[0].rect.x,1);near(far.placements[0].rect.y,1);near(far.placements[1].rect.x,6);
 const hit=solve(TL([tl('A',1,1),tl('B',1.5,1.2)],{gap:.25}));
 assert.ok(hit.ok);
 const [a,b]=hit.placements.map(p=>p.rect);
 assert.ok(!(a.x+a.width+.25-1e-6>b.x&&b.x+b.width+.25-1e-6>a.x&&!apart(a,b,.25)),'no overlap within the gap');
 const wall=solve(TL([tl('A',3.2,3.2),tl('W',3,3,2,1,false)],{gap:.1}));
 assert.ok(wall.ok);assert.deepEqual(wall.placements.map(p=>p.id),['A'],'only movable items come back');
 const r=wall.placements[0].rect;assert.ok(r.x+r.width<=3-.1+1e-6||r.x>=5+.1-1e-6||r.y+r.height<=3-.1+1e-6||r.y>=4+.1-1e-6);
 // contradictory: an item wider than the container
 assert.equal(solve(TL([tl('Big',0,0,20,1)],{})).reason,'infeasible');
 assert.equal(solve({}).reason,'invalid-input');
});
