// constrain#5: linked windows follow the stage with staged bounds updates, not a new manager.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,place,desk,assertLinked,near} from './window-algebra-helpers.mjs';

const rig=(options={})=>{
 const queue=[];
 const d=desk({link:true,connect:{schedule:task=>queue.push(task)},...options});
 const flush=()=>{while(queue.length)queue.shift()();};
 return {...d,queue,flush};
};
const at=(wm)=>['earth','mars'].map(id=>place(wm,id));

test('shrinking and growing the stage repeatedly keeps the link, the user\'s layout and the history',()=>{
 const {wm,floating,connection,flush}=rig({windows:{earth:{x:300,y:100,width:300,height:200},mars:{x:624,y:100,width:300,height:200}}});
 const home=at(wm);
 const steps=wm.log.length,undoLabel=wm.undoLabel,rules=JSON.stringify(wm.getState().config.rules);
 let notified=0;wm.subscribe(()=>{notified+=1;});
 for(let i=0;i<5;i+=1){
  floating.stage.set({width:700,height:400});flush();
  assertLinked(wm,{stage:{width:700,height:400}});
  floating.stage.set({width:1000,height:600});flush();
  assertLinked(wm);
  assert.deepEqual(at(wm),home,`cycle ${i}: back where the user left it`);
 }
 assert.equal(notified,10,'one notification per change of stage, no loops');
 assert.equal(wm.undoLabel,undoLabel,'no history spam: the user\'s last step is still the one to undo');
 assert.equal(wm.log.length,steps+20,'two window commands per reflow, logged so a replay lands on the same state');
 assert.equal(wm.canUndo,true);
 assert.equal(JSON.stringify(wm.getState().config.rules),rules);
 assert.equal(connection.link('pair').enabled,true);
});

test('the same stage twice, or a stage that changes nothing, schedules nothing and moves nothing',()=>{
 const {wm,floating,queue,flush}=rig();
 const state=wm.getState();
 assert.equal(floating.stage.set({width:1000,height:600}),false);
 assert.equal(queue.length,0);
 floating.stage.set({width:2000,height:600});flush();
 assert.equal(wm.getState(),state,'a bigger stage where everything already fits does not touch the manager');
});

test('a hidden, zero-sized or too small stage keeps the last accepted layout and recovers on expansion',()=>{
 const limit={constraints:{minWidth:300}};
 const {wm,floating,connection,flush}=rig({windows:{earth:{placement:{x:300,y:100,width:300,height:200},...limit},mars:{placement:{x:624,y:100,width:300,height:200},...limit}}});
 const home=at(wm);
 for(const hide of [{hidden:true},{width:0,height:0},{width:500,height:0},null,{width:'50%',height:600},{width:NaN,height:600}]){
  floating.stage.set(hide);flush();
  assert.deepEqual(at(wm),home,`kept for ${JSON.stringify(hide)}`);
  const status=connection.link('pair').status;
  assert.equal(status.state,'suspended');
  assert.match(status.reasons[0].reason,/^stage-(hidden|zero-size|unavailable|unresolved)$/);
 }
 // a stage too small for two windows of 300 and a gap: infeasible, nothing moves, nothing is half placed
 floating.stage.set({width:500,height:600});flush();
 assert.deepEqual(at(wm),home);
 assert.equal(connection.reflow().groups[0].state,'infeasible');
 floating.stage.set({width:1000,height:600});flush();
 assert.deepEqual(at(wm),home);assertLinked(wm);
 assert.equal(connection.link('pair').status.state,'active');
});

test('a stage change during a gesture waits for it, then reflows once',()=>{
 const {wm,floating,flush}=rig({windows:{earth:{x:300,y:100,width:300,height:200},mars:{x:624,y:100,width:300,height:200}}});
 const edit=wm.beginEdit('earth',{kind:'move'});
 edit.update({dx:-100,dy:0});
 floating.stage.set({width:700,height:400});flush();
 assert.equal(place(wm,'mars').x+300>700,true,'the gesture is not interrupted');
 edit.update({dx:-100,dy:10});
 edit.commit();flush();
 assertLinked(wm,{stage:{width:700,height:400}});
 const cancelled=wm.beginEdit('earth',{kind:'move'});cancelled.update({dx:50,dy:0});
 floating.stage.set({width:1000,height:600});flush();cancelled.cancel();flush();
 assertLinked(wm);
});

test('stage.observe follows an element, reports hidden and zero sizes, and cleans up',()=>{
 const {floating}=rig();
 const observers=[];
 class FakeObserver{constructor(cb){this.cb=cb;this.on=false;observers.push(this);}observe(){this.on=true;}disconnect(){this.on=false;}}
 const element={isConnected:true,clientWidth:800,clientHeight:500,checkVisibility:()=>true};
 const watch=floating.stage.observe(element,{ResizeObserver:FakeObserver});
 assert.deepEqual(floating.stage.read().rect,{x:0,y:0,width:800,height:500});
 element.clientWidth=640;observers[0].cb();assert.equal(floating.stage.read().rect.width,640);
 element.checkVisibility=()=>false;observers[0].cb();assert.equal(floating.stage.read().reason,'stage-hidden');
 element.checkVisibility=()=>true;element.clientHeight=0;observers[0].cb();assert.equal(floating.stage.read().reason,'stage-zero-size');
 watch.dispose();watch.dispose();assert.equal(observers[0].on,false);
 const again=floating.stage.observe(element,{ResizeObserver:FakeObserver});
 again[Symbol.dispose]();assert.equal(observers[1].on,false);
});

test('disposing the connection stops reflowing; the links stay with the workspace',()=>{
 const {wm,floating,connection,flush}=rig({windows:{earth:{x:300,y:100,width:300,height:200},mars:{x:624,y:100,width:300,height:200}}});
 connection.dispose();
 const state=wm.getState();
 floating.stage.set({width:700,height:400});flush();
 assert.equal(wm.getState(),state);
 assert.equal(connection.reflow().reason,'disposed');
});
