// Regression tests for the review of the Window Algebra adapter (constrain#46): each case is one reviewer probe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk,assertLinked} from './window-algebra-helpers.mjs';
import {MAX_COMPONENT} from '../extensions/window-algebra-links.mjs';
import {clearSolveCache,solveCount} from '../extensions/window-algebra-solve.mjs';

const sync={schedule:task=>task()};
const origin={x:20,y:40,width:300,height:200};
const move=(id,phase,x,gesture='g1')=>({type:'window/move',id:'earth',x,y:40,gesture,intent:{id:gesture,kind:'move',phase,origin,source:'mouse',direction:'ltr'}});

test('S1: one joint solve serves a whole command, in every window count',()=>{
 for(const n of [2,4,8]){
  const windows={};for(let i=0;i<n;i+=1)windows['w'+i]={x:i*110,y:50,width:100,height:100};
  const {wm}=desk({windows,stage:{width:4000,height:1000},link:{id:'A',members:Object.keys(windows),gap:5}});
  clearSolveCache();
  const before=solveCount();
  const out=wm.dispatch({type:'window/move',id:'w0',x:30,y:70});
  assert.ok(out.ok,JSON.stringify(out));
  assert.equal(solveCount()-before,1,`${n} windows: the preference, the companions and the integrity check share one solve`);
 }
});

test('S2: the bypass is decided when a gesture starts and kept for all of it',()=>{
 const {wm,connection}=desk({link:true});
 connection.dispatch(move('earth','start',30));
 const hold=connection.bypass.hold();
 connection.dispatch(move('earth','update',60));
 assertLinked(wm);near(place(wm,'earth').x,60,'earth followed the pointer');
 near(place(wm,'mars').x,60+300+24,'the links held: Alt pressed mid-gesture is not a bypass');
 hold.dispose();
 connection.dispatch(move('earth','commit',60));
 // the converse: started bypassed, released mid-gesture
 const second=connection.bypass.hold();
 connection.dispatch(move('earth','start',100,'g2'));
 second.dispose();
 connection.dispatch(move('earth','update',140,'g2'));
 near(place(wm,'mars').x,384,'mars stayed: the gesture started bypassed and stays bypassed');
 connection.dispatch(move('earth','commit',140,'g2'));
});

test('S3: a preview consumes nothing: not the one-shot bypass, not a gesture id',()=>{
 const {wm,connection}=desk({link:true});
 connection.bypass.next();
 connection.preview({type:'window/move',id:'earth',x:100,y:40});
 assert.equal(connection.bypass.pending,true,'still pending after a preview');
 connection.preview(move('earth','start',100,'gp'));
 assert.equal(connection.bypass.pending,true);
 // the next real gesture is the bypassed one
 connection.dispatch(move('earth','start',100,'g3'));
 assert.equal(connection.bypass.pending,false);
 near(place(wm,'mars').x,344,'bypassed');
 connection.dispatch(move('earth','commit',100,'g3'));
 // a preview of a gesture id never recorded one: with no bypass the links apply
 connection.preview(move('earth','update',200,'gp'));
 connection.dispatch(move('earth','start',200,'gp'));
 near(place(wm,'mars').x,200+324,'a later real gesture with that id is linked');
});

const fits=(wm,width,ids=['earth','mars'])=>ids.every(id=>{const r=place(wm,id);return r.x>=-1e-6&&r.x+r.width<=width+1e-6;});
test('S4: a reflow is not blocked forever by an edit session that ended without commit or cancel',()=>{
 const rig=()=>desk({windows:{earth:{x:20,y:40,width:300,height:200},mars:{x:400,y:70,width:300,height:200},x:{x:0,y:300,width:100,height:100}},link:true,connect:sync});
 {
  const {wm,floating}=rig();
  const s=wm.beginEdit('earth',{kind:'move'});s.update({dx:10,dy:0});
  wm.move('earth',{x:5});assert.equal(s.status,'superseded');
  floating.stage.set({width:500,height:600});
  assert.ok(fits(wm,500),'reflowed after the session was superseded');
 }
 {
  const {wm,floating}=rig();
  const s=wm.beginEdit('x',{kind:'move'});s.update({dx:10,dy:0});wm.close('x');
  assert.equal(s.status,'target-removed');
  floating.stage.set({width:500,height:600});
  assert.ok(fits(wm,500),'reflowed after the edited window closed');
 }
 {
  const {wm,floating}=rig();
  const s=wm.beginEdit('earth',{kind:'move'});s.update({dx:10,dy:0});
  wm.undo();wm.redo();
  floating.stage.set({width:500,height:600});
  assert.ok(fits(wm,500),'reflowed after undo ended the session');
  assert.equal(s.status==='open',false);
 }
});

test('S5: undo, redo and restore that bring back a layout larger than the stage reflow it',()=>{
 const {wm,floating}=desk({windows:{earth:{x:352,y:40,width:300,height:200},mars:{x:676,y:40,width:300,height:200}},link:true,connect:sync});
 wm.move('earth',{y:100});
 floating.stage.set({width:700,height:600});
 const fits=()=>{const m=place(wm,'mars');return m.x+m.width<=700+1e-6&&place(wm,'earth').x>=-1e-6;};
 assert.ok(fits());
 wm.undo();assert.ok(fits(),'after undo');
 wm.redo();assert.ok(fits(),'after redo');
 const saved=desk({windows:{earth:{x:352,y:40,width:300,height:200},mars:{x:676,y:40,width:300,height:200}},link:true}).wm.snapshot();
 const out=wm.restoreState(saved);assert.ok(out.ok);assert.ok(fits(),'after restore');
});

test('S6: a function stage is read at every evaluation and changes it sees reflow the group',async()=>{
 const tick=()=>new Promise(r=>queueMicrotask(r));
 let W=1000;
 const queue=[];
 const {wm,connection}=desk({link:true,stage:()=>({width:W,height:600}),connect:{schedule:task=>queue.push(task)}});
 const flush=()=>{while(queue.length)queue.shift()();};
 W=400;
 // no event fired; the next policy evaluation notices and a reflow is scheduled, so the group does not stay stranded
 const refused=wm.move('earth',{x:20});
 assert.equal(refused.ok,false,'a stage too small for the group refuses with the reasons');
 await tick();
 assert.equal(connection.link('pair').status.state,'active');
 flush();
 W=1200;
 const out=wm.move('earth',{x:20});
 assert.ok(out.ok,JSON.stringify(out));
 await tick();flush();
 assertLinked(wm,{stage:{width:1200,height:600}});
 W=800;
 wm.move('earth',{x:30});await tick();flush();
 assertLinked(wm,{stage:{width:800,height:600}});
});

test('S8: a generic bypass never turns linking off; only the preference name or link:<id> does',()=>{
 for(const bypass of [true,['constrain/links:integrity'],['host'],['constrain/links:integrity','host']]){
  const {wm}=desk({link:true});
  const out=wm.dispatch({type:'window/move',id:'earth',x:100,y:40,bypass});
  assert.ok(out.ok,JSON.stringify([bypass,out]));
  assertLinked(wm);near(place(wm,'earth').x,100,JSON.stringify(bypass));
 }
 {
  const {wm}=desk({link:true});
  const s=wm.beginEdit('earth',{kind:'move',bypass:true});s.update({dx:50,dy:0});s.commit();
  assertLinked(wm);
  near(place(wm,'mars').x,place(wm,'earth').x+324,'a snap bypass (bypass: true) from an edit session keeps the link');
 }
 for(const bypass of [['constrain/links'],['link:pair']]){
  const {wm}=desk({link:true});
  const out=wm.dispatch({type:'window/move',id:'earth',x:100,y:40,bypass});
  assert.ok(out.ok);near(place(wm,'mars').x,344,JSON.stringify(bypass));
 }
});

test('S9: a change of size limits repairs the group in the same undo step',()=>{
 const {wm}=desk({link:true});
 const steps=wm.undoLabel;
 const out=wm.dispatch({type:'window/set-constraints',id:'mars',constraints:{minWidth:400}});
 assert.ok(out.ok);
 assertLinked(wm);
 near(place(wm,'earth').width,400,'the linked sizes follow');
 wm.undo();
 near(place(wm,'earth').width,300,'one undo takes back the constraint and the repair');
 near(place(wm,'mars').width,300);
 assert.equal(wm.undoLabel,steps);
});

test('S10: a component bigger than the cap is refused when the link is added',()=>{
 const windows={};for(let i=0;i<MAX_COMPONENT+2;i+=1)windows['w'+i]={x:(i%6)*150,y:Math.floor(i/6)*150,width:100,height:100};
 const {wm,connection}=desk({windows,stage:{width:5000,height:5000}});
 const ids=Object.keys(windows);
 const a=connection.add({id:'A',members:ids.slice(0,MAX_COMPONENT),gap:5,size:'none'});
 assert.ok(a.ok,JSON.stringify(a));
 const b=connection.add({id:'B',members:ids.slice(MAX_COMPONENT-1),gap:5,size:'none'});
 assert.equal(b.ok,false);assert.equal(b.reason,'limit-exceeded');assert.equal(b.category,'conflict');
 assert.ok(b.detail.members>MAX_COMPONENT&&b.detail.limit===MAX_COMPONENT);
 assert.equal(connection.links.length,1);
 assert.ok(connection.add({id:'C',members:ids.slice(MAX_COMPONENT),gap:5,size:'none'}).ok);
 const u=connection.update('C',{members:ids.slice(MAX_COMPONENT-1)});
 assert.equal(u.reason,'limit-exceeded');
 const imp=connection.import({kind:'constrain/window-algebra/links',version:1,links:[{id:'A',members:ids.slice(0,MAX_COMPONENT)},{id:'B',members:ids.slice(MAX_COMPONENT-1)}]});
 assert.equal(imp.reason,'limit-exceeded');
 const moved=wm.move('w0',{x:10});assert.ok(moved.ok);
});

test('S11: a restore or import with contradictory links is refused, changing nothing',()=>{
 const {wm,connection}=desk({link:true});
 const snap=wm.snapshot();
 const rules=snap.config.rules.slice();
 const contradictory=structuredClone(snap);
 const carrier=structuredClone(rules[0]);carrier.id='constrain/link:x';
 carrier.match.app=carrier.match.app.replace('"gap":24','"gap":0');
 contradictory.config.rules.push(carrier);
 const before=wm.getState(),log=wm.log.length;
 const out=connection.restore(contradictory);
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');assert.equal(out.category,'conflict');
 assert.ok(out.detail.blockedBy.length>0);
 assert.equal(wm.getState(),before);assert.equal(wm.log.length,log);
 const imp=connection.import({kind:'constrain/window-algebra/links',version:1,links:[{id:'p',members:['earth','mars'],gap:5},{id:'q',members:['earth','mars'],gap:50}]},{place:false});
 assert.equal(imp.ok,false);assert.equal(imp.reason,'infeasible');
 assert.equal(wm.getState(),before);
 const add=connection.add({id:'z',members:['earth','mars'],gap:3},{place:false});
 assert.equal(add.ok,false);assert.equal(add.reason,'infeasible');
});

test('nits: a rejection carries the shared contract only, with extra information under detail',()=>{
 const {wm,connection}=desk({link:true});
 const bad=[
  connection.add({members:['earth','zzz']}),
  connection.remove('nope'),
  connection.restore('{bad'),
  (()=>{const s=wm.snapshot();s.config.rules[0].match.app+='x';return connection.restore(s);})(),
  connection.add({id:'pair',members:['earth','mars']}),
  (()=>{const s=wm.snapshot();s.config.rules[0].match.app=s.config.rules[0].match.app.replace('"v":1','"v":9');return connection.restore(s);})(),
 ];
 for(const r of bad){
  assert.equal(r.ok,false);assert.equal(r.outcome,'rejected');
  const extra=Object.keys(r).filter(k=>!['ok','outcome','reason','category','message','detail'].includes(k));
  assert.deepEqual(extra,[],JSON.stringify(r));
  assert.ok(['invalid','missing','conflict','failed'].includes(r.category));
  assert.equal('code' in r,false);
 }
 const refused=connection.update('pair',{members:['earth','mars'],gap:5000});
 assert.equal(refused.ok,false);
 assert.deepEqual(Object.keys(refused).filter(k=>!['ok','outcome','reason','category','message','detail'].includes(k)),[],'a refusal by the manager too');
});

test('nits: a stage change that moves several groups is one transaction, and the log stays bounded',()=>{
 const windows={a:{x:0,y:0,width:100,height:100},b:{x:124,y:0,width:100,height:100},c:{x:700,y:300,width:100,height:100},d:{x:824,y:300,width:100,height:100}};
 const {wm,floating,connection}=desk({windows,connect:sync});
 assert.ok(connection.add({id:'ab',members:['a','b'],gap:24}).ok);assert.ok(connection.add({id:'cd',members:['c','d'],gap:24}).ok);
 wm.move('a',{x:600,y:0});
 let notified=0;wm.subscribe(()=>{notified+=1;});
 const n0=wm.log.length;
 floating.stage.set({width:700,height:600});
 assert.equal(notified,1,'both groups moved in one transaction');
 assert.ok(wm.log.length-n0<=4,'one command per moved window');
 for(let w=900;w>=650;w-=10)floating.stage.set({width:w,height:600});
 for(let w=650;w<=1000;w+=10)floating.stage.set({width:w,height:600});
 assert.ok(notified<=1+60,'at most one notification per stage change');
 assertLinked(wm,{a:'a',b:'b',stage:{width:1000,height:600}});
});
