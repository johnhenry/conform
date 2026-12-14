import test from 'node:test';
import assert from 'node:assert/strict';
import {constrain,createLayout,createFrameScheduler,equal,atMost} from '../model/index.mjs';

// A hand-driven scheduler: tasks wait until the test runs a frame.
const manual=()=>{
 const queue=[];
 const schedule=task=>{queue.push(task);};
 schedule.frame=()=>{const run=queue.splice(0);run.forEach(task=>task());return run.length;};
 schedule.size=()=>queue.length;
 return schedule;
};
const make=()=>constrain({a:0,b:0});

test('default timing is unchanged: listeners run inside the commit that changed them',()=>{
 const m=make(),seen=[];
 m.subscribe(v=>seen.push(v.a));
 m.edit('a',1);m.edit('a',2);
 assert.deepEqual(seen,[1,2]);
 const targeted=[];m.subscribe('a',v=>targeted.push(v));m.edit('a',3);
 assert.deepEqual(targeted,[3]);
});

test('a burst of edits is one delivery with the last value and the previous delivered one',()=>{
 const m=make(),frame=manual(),seen=[];
 m.subscribe('a',(value,previous)=>seen.push([value,previous]),{schedule:frame});
 m.edit('a',1);m.edit('a',2);m.edit('a',3);
 assert.deepEqual(seen,[]);
 assert.equal(frame.size(),1,'one task per burst');
 frame.frame();
 assert.deepEqual(seen,[[3,0]]);
 m.edit('a',4);frame.frame();
 assert.deepEqual(seen,[[3,0],[4,3]]);
});

test('full-model watchers coalesce the same way and read the latest values',()=>{
 const m=make(),frame=manual(),seen=[];
 m.subscribe((values,previous)=>seen.push([values,previous]),{schedule:frame});
 m.edit('a',1);m.edit('b',2);
 frame.frame();
 assert.deepEqual(seen,[[{a:1,b:2},{a:0,b:0}]]);
 assert.notEqual(seen[0][0],seen[0][1]);
});

test('returning to the delivered value delivers nothing; unrelated edits schedule no work',()=>{
 const m=make(),frame=manual(),seen=[];
 m.subscribe('a',v=>seen.push(v),{schedule:frame});
 m.edit('b',5);m.edit('b',6);
 assert.equal(frame.size(),0,'an unchanged selection asks for no task');
 m.edit('a',1);m.edit('a',0);
 frame.frame();
 assert.deepEqual(seen,[]);
 m.edit('a',2);frame.frame();assert.deepEqual(seen,[2]);
});

test('disposal, cancel and flush',()=>{
 const m=make(),frame=manual(),seen=[];
 const stop=m.subscribe('a',v=>seen.push(v),{schedule:frame});
 m.edit('a',1);
 assert.equal(stop.pending,true);
 stop();
 assert.equal(stop.closed,true);assert.equal(stop.pending,false);
 frame.frame();
 assert.deepEqual(seen,[],'a disposed watcher gets no pending callback');
 m.edit('a',2);assert.equal(frame.size(),0);
 stop();// idempotent

 const watch=m.observe('a',(v,p)=>seen.push([v,p]),{schedule:frame});
 m.edit('a',3);
 watch.flush();
 assert.deepEqual(seen,[[3,2]]);assert.equal(watch.pending,false);
 frame.frame();assert.equal(seen.length,1,'the flushed task is a no-op');
 m.edit('a',4);
 watch.cancel();
 frame.frame();assert.equal(seen.length,1,'cancel drops the pending delivery');
 m.edit('a',5);frame.frame();
 assert.deepEqual(seen.at(-1),[5,3],'previous is the last delivered value, not the cancelled one');
 watch.dispose();assert.equal(watch.closed,true);
 m.edit('a',6);frame.frame();assert.equal(seen.length,2);
 {
  using scoped=m.observe('a',v=>seen.push(v),{schedule:frame});
  m.edit('a',7);assert.equal(scoped.pending,true);
 }
 frame.frame();assert.equal(seen.length,2,'leaving a using block disposes and drops the task');
});

test('flush with nothing pending is a no-op, and it cannot run inside a transaction or simulation',()=>{
 const m=make(),frame=manual(),seen=[];
 const w=m.observe('a',v=>seen.push(v),{schedule:frame});
 w.flush();assert.deepEqual(seen,[]);
 m.edit('a',1);
 assert.throws(()=>m.simulate(()=>w.flush()),/Cannot flush/);
 assert.throws(()=>m.transaction(()=>w.flush()),/Cannot flush/);
 assert.equal(w.pending,true);
 w.flush();assert.deepEqual(seen,[1]);
});

test('reentrant edits from a scheduled listener are delivered by a later task, never recursively',()=>{
 const m=make(),frame=manual(),seen=[];
 m.add(atMost(m.refs.a,10));
 m.subscribe('a',value=>{seen.push(value);if(value===1)m.edit('a',2);},{schedule:frame});
 m.edit('a',1);
 frame.frame();
 assert.deepEqual(seen,[1]);
 assert.equal(frame.size(),1);
 frame.frame();
 assert.deepEqual(seen,[1,2]);
});

test('rollback, simulation and a rejected edit notify and schedule nothing',()=>{
 const m=make(),frame=manual(),seen=[];
 m.add(atMost(m.refs.a,5));
 m.subscribe('a',v=>seen.push(v),{schedule:frame});
 m.simulate(t=>t.edit('a',3));
 m.transaction(t=>{t.edit('a',4);t.add(equal(t.refs.a,9));});
 assert.equal(m.add(equal(m.refs.a,9)).ok,false);
 assert.equal(frame.size(),0);
 frame.frame();assert.deepEqual(seen,[]);
 // A committed transaction is one delivery with its final value.
 m.transaction(t=>{t.edit('a',1);t.edit('a',2);});
 assert.equal(frame.size(),1);frame.frame();assert.deepEqual(seen,[2]);
});

test('undo and redo deliver through the scheduler; a deleted target arrives as undefined',()=>{
 const m=make(),frame=manual(),seen=[];
 m.subscribe('a',v=>seen.push(v),{schedule:frame});
 m.edit('a',1);frame.frame();
 m.undo();frame.frame();
 m.redo();frame.frame();
 assert.deepEqual(seen,[1,0,1]);
 const layout=createLayout({bounds:{width:400,height:300},objects:{p:{x:10,y:10,width:100,height:80},q:{x:200,y:10,width:100,height:80}}});
 const gone=[];
 layout.subscribe('q.x',v=>gone.push(v),{schedule:frame});
 layout.deleteObject('q');frame.frame();
 assert.deepEqual(gone,[undefined]);
 layout.undo();frame.frame();
 assert.equal(typeof gone.at(-1),'number');
});

test('one scheduler serves several watchers; each distinct task runs once per frame',()=>{
 const m=make(),frame=createFrameScheduler(task=>{queued.push(task);return queued.length;},()=>{}),queued=[];
 const seen=[];
 m.subscribe('a',v=>seen.push(['a',v]),{schedule:frame});
 m.subscribe('b',v=>seen.push(['b',v]),{schedule:frame});
 m.edit('a',1);m.edit('b',2);m.edit('a',3);
 assert.equal(queued.length,1,'one frame request');
 queued.shift()();
 assert.deepEqual(seen,[['a',3],['b',2]]);
});

test('createFrameScheduler: cancel drops the frame, flush runs it now',()=>{
 const requested=[],cancelled=[];
 const frame=createFrameScheduler(fn=>{requested.push(fn);return requested.length;},handle=>cancelled.push(handle));
 let ran=0;const task=()=>{ran++;};
 frame(task);frame(task);
 assert.equal(requested.length,1);
 frame.cancel();assert.deepEqual(cancelled,[1]);
 requested[0]();assert.equal(ran,0,'a cancelled frame runs nothing');
 frame(task);frame.flush();assert.equal(ran,1);
 frame.flush();assert.equal(ran,1,'nothing left to flush');
 // Without arguments it falls back to timers outside a browser.
 const timed=createFrameScheduler();
 return new Promise(resolve=>{timed(()=>resolve());});
});

test('options are validated',()=>{
 const m=make();
 assert.throws(()=>m.subscribe(()=>{},{schedule:5}),TypeError);
 assert.throws(()=>m.subscribe('a',()=>{},{when:'later'}),TypeError);
 assert.throws(()=>m.subscribe('a',()=>{},null),TypeError);
 assert.throws(()=>m.subscribe('a',{schedule:()=>{}}),TypeError);
});

test('a throwing scheduled listener is reported and does not stop the next delivery',()=>{
 const m=make(),frame=manual(),reported=[];
 const original=globalThis.reportError;globalThis.reportError=e=>reported.push(e.message);
 try{
  let calls=0;
  m.subscribe('a',()=>{calls++;throw new Error('boom');},{schedule:frame});
  m.edit('a',1);frame.frame();
  m.edit('a',2);frame.frame();
  assert.equal(calls,2);assert.deepEqual(reported,['boom','boom']);
 }finally{globalThis.reportError=original;}
});
