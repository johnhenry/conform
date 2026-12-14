// Regression tests for the review of the pure core, filtered history, scheduling and geometry recipes (PR 42).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atLeast,atMost,createFrameScheduler} from '../model/index.mjs';
import {createState,reduce,portableRules,readValues} from '../model/core.mjs';
import {nonlinear} from '../model/nonlinear.mjs';
import {inside,span} from '../model/recipes.mjs';

const objects=()=>structuredClone({frame:{x:0,y:0,width:100,height:100},a:{x:50,y:100,width:100,height:50},b:{x:200,y:100,width:100,height:50},c:{x:400,y:100,width:60,height:50}});
const layout=(extra={})=>createLayout({bounds:{width:800,height:400},objects:objects(),...extra});
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-6,`${message??''} ${a} != ${b}`);
const manual=()=>{const queue=[];const schedule=task=>{queue.push(task);};return Object.assign(schedule,{run:()=>queue.splice(0).forEach(task=>task()),size:()=>queue.length});};
const silently=fn=>{const error=console.error,report=globalThis.reportError;const seen=[];console.error=e=>seen.push(e);globalThis.reportError=e=>seen.push(e);try{fn();}finally{console.error=error;globalThis.reportError=report;}return seen;};

// 1. span
test('span with order fixed needs an explicit x or y axis',()=>{
 const L=layout(),[frame,a,b]=['frame','a','b'].map(id=>L.object(id));
 assert.throws(()=>span(frame,[a,b],{order:'fixed'}),/axis/);
 assert.throws(()=>span(frame,[a,b],{order:'fixed',axis:'both'}),/axis/);
 assert.throws(()=>span(frame,[a,b],{order:'fixed',axis:'z'}),/axis/);
 assert.equal(span(frame,[a,b],{order:'fixed',axis:'x'}).length,4);
});

test('span rejects members listed against their current positions',()=>{
 const L=layout(),[frame,a,b]=['frame','a','b'].map(id=>L.object(id));
 const before=L.snapshot;
 const refused=L.add(span(frame,[b,a],{order:'fixed',axis:'x'}));
 assert.equal(refused.ok,false);assert.equal(refused.outcome,'rejected');
 assert.ok(['invalid-input','infeasible'].includes(refused.reason),refused.reason);
 assert.match(refused.message,/order/i);
 assert.deepEqual(L.snapshot,before,'nothing collapsed');
 assert.equal('code' in refused,false);
 // A correct listing still works, and a transaction or replace goes through the same check.
 assert.ok(L.add(span(frame,[a,b],{order:'fixed',axis:'x'})).ok);
 const M=layout();
 assert.equal(M.transaction(t=>{t.add(span(M.object('frame'),[M.object('b'),M.object('a')],{order:'fixed',axis:'x'}));}).ok,false);
 const handle=M.add(equal(M.object('a').y,100)).handle;
 assert.equal(M.replace(handle,span(M.object('frame'),[M.object('b'),M.object('a')],{order:'fixed',axis:'x'})).ok,false);
});

test('span: dragging a member past its neighbour pushes the neighbour',()=>{
 const L=layout(),[frame,a,b]=['frame','a','b'].map(id=>L.object(id));
 assert.ok(L.add(span(frame,[a,b],{order:'fixed',axis:'x'})).ok);
 const moved=L.edit('a',{x:600});
 assert.ok(moved.ok);
 assert.ok(L.values.b.x>=L.values.a.x-1e-6,'b is pushed to stay at or after a');
});

test('span on a scalar model without top and bottom explains the axis',()=>{
 const m=createModel({values:{box:{left:0,right:10},a:{left:5,right:20},b:{left:6,right:30}},solver:nonlinear()});
 const {box,a,b}=m.refs;
 assert.throws(()=>span(box,[a,b],{order:'extrema'}),/axis/);
 assert.throws(()=>span(box,[a,b],{order:'fixed'}),/axis/);
 assert.ok(m.add(span(box,[a,b],{order:'fixed',axis:'x'})).ok);
 assert.throws(()=>span({left:1},[a,b],{order:'fixed',axis:'x'}),/model-owned|left/);
});

// 2. inside never shrinks by default
test('inside refuses a container too small instead of shrinking the item',()=>{
 const L=layout(),[a,frame]=[L.object('a'),L.object('frame')];
 const before=L.snapshot;
 const refused=L.add(inside(a,frame,{inset:10}));
 assert.equal(refused.ok,false);assert.equal(refused.reason,'infeasible');assert.equal(refused.category,'conflict');
 assert.deepEqual(L.snapshot,before);
 assert.deepEqual(L.values.a,objects().a,'the item kept its size');
 const small=createLayout({bounds:{width:200,height:400},objects:{a:{x:20,y:20,width:150,height:50}}});
 const r=small.add(inside(small.object('a'),small.container,{inset:30}));
 assert.equal(r.ok,false);assert.equal(r.reason,'infeasible');
 assert.equal(small.values.a.width,150);
});

test('inside with shrink:true opts in to shrinking',()=>{
 const L=layout(),[a,frame]=[L.object('a'),L.object('frame')];
 const r=L.add(inside(a,frame,{inset:10,shrink:true}));
 assert.ok(r.ok,r.message);
 near(L.values.a.width,80);
 assert.throws(()=>inside(a,frame,{shrink:'yes'}),/shrink/);
});

test('inside still fits an item that fits, and a preference strength may yield',()=>{
 const L=layout({bounds:{width:800,height:400}}),a=L.object('a');
 assert.ok(L.add(inside(a,L.container,{inset:10})).ok);
 const L2=layout(),f=L2.object('frame');
 assert.ok(L2.add(inside(L2.object('a'),f,{inset:10,strength:'weak'})).ok);
});

// 3 and 4. scheduling
test('a throwing scheduler does not wedge the watcher',()=>{
 const m=createModel({values:{a:0}});
 let throwOnce=true;const seen=[];
 const stop=m.subscribe('a',(v,p)=>seen.push([v,p]),{schedule:task=>{if(throwOnce){throwOnce=false;throw new Error('boom');}task();}});
 const reported=silently(()=>m.edit('a',1));
 assert.equal(reported.length,1);
 assert.equal(stop.pending,false,'pending is reset');
 m.edit('a',2);
 assert.deepEqual(seen,[[2,0]]);
});

test('a throwing requestFrame does not wedge the frame scheduler',()=>{
 let fail=true,runs=0;const requested=[];
 const frame=createFrameScheduler(fn=>{if(fail){fail=false;throw new Error('no frame');}requested.push(fn);return requested.length;},()=>{});
 const task=()=>{runs++;};
 assert.throws(()=>frame(task),/no frame/);
 frame(task);assert.equal(requested.length,1,'the next call asks for a frame again');
 requested[0]();assert.equal(runs,1);
});

test('a custom requestFrame without cancelFrame never clears an unrelated timer',async()=>{
 let fired=false;const timer=setTimeout(()=>{fired=true;},30);
 const frame=createFrameScheduler(()=>Number(timer));
 frame(()=>{});frame.cancel();frame.flush();
 await new Promise(resolve=>setTimeout(resolve,80));
 assert.equal(fired,true);
});

test('cancel reports the last delivered value as previous',()=>{
 const m=createModel({values:{a:0}}),queue=manual(),got=[];
 const w=m.observe('a',(v,p)=>got.push([v,p]),{schedule:queue});
 m.edit('a',1);queue.run();
 m.edit('a',5);w.cancel();queue.run();
 assert.deepEqual(got,[[1,0]]);
 m.edit('a',6);queue.run();
 assert.deepEqual(got.at(-1),[6,1],'previous is what the listener last saw');
});

// 5. rule IDs
test('the instance burns no rule ID on a plain rejected add',()=>{
 const m=createModel({values:{a:0,b:10}});
 assert.equal(m.add(atLeast(m.refs.a,100),atMost(m.refs.a,5)).ok,false);
 assert.deepEqual(m.add(equal(m.refs.b,m.refs.a.plus(10))).handle.ids,['r1']);
 const L=layout();
 assert.equal(L.add(atLeast(L.object('a').x,5000)).ok,false);
 assert.deepEqual(L.add(equal(L.object('b').y,L.object('a').y)).handle.ids,['r1']);
 assert.equal(L.replace('r9',equal(L.object('b').y,1)).ok,false);
 assert.deepEqual(L.add(equal(L.object('c').y,L.object('a').y)).handle.ids,['r2']);
});

test('simulate and a rolled-back transaction still burn the IDs of handles that escaped',()=>{
 const m=createModel({values:{a:0,b:10}});
 m.simulate(x=>{x.add(equal(x.refs.b,x.refs.a.plus(10)));});
 assert.deepEqual(m.add(equal(m.refs.b,m.refs.a.plus(10))).handle.ids,['r2']);
 const n=createModel({values:{a:0,b:10}});
 n.transaction(x=>{x.add(equal(x.refs.b,x.refs.a.plus(10)));x.edit('missing',1);});
 assert.deepEqual(n.add(equal(n.refs.b,n.refs.a.plus(10))).handle.ids,['r2']);
});

test('the pure core and the instance agree on a rejected add',()=>{
 const m=createModel({values:{a:0,b:10}});
 const {state}=createState({kind:'scalars',values:{a:0,b:10}});
 const bad=portableRules(state,x=>[atLeast(x.refs.a,100),atMost(x.refs.a,5)]).rules;
 const good=portableRules(state,x=>equal(x.refs.b,x.refs.a.plus(10))).rules;
 m.add(atLeast(m.refs.a,100),atMost(m.refs.a,5));
 const rejected=reduce(state,{type:'add',rules:bad});
 assert.equal(rejected.ok,false);
 assert.deepEqual(reduce(rejected.state,{type:'add',rules:good}).ids,m.add(equal(m.refs.b,m.refs.a.plus(10))).handle.ids);
});

// 6. core failure shape
const FAILURE=['ok','outcome','reason','category','message','detail','state','values'];
test('every core failure has the shared result shape and no code',()=>{
 const {state}=createState({kind:'scalars',values:{a:0}});
 const failures=[
  reduce({format:'constrain-state',version:1,sequence:0,snapshot:{}},{type:'edit',target:'a',value:1}),
  reduce(null,{type:'edit',target:'a',value:1}),
  reduce({...state,version:2},{type:'edit',target:'a',value:1}),
  reduce(state,{type:'edit',target:'zz',value:1}),
  reduce(state,{type:'nope'}),
  createState({kind:'nope'}),createState({version:99,kind:'scalars'}),createState(null),
  portableRules({...state,version:7},x=>equal(x.refs.a,1))
 ];
 for(const [i,f] of failures.entries()){
  assert.equal(f.ok,false,'case '+i);assert.equal(f.outcome,'rejected','case '+i);
  assert.equal(typeof f.reason,'string');assert.ok(['invalid','missing','conflict','failed'].includes(f.category));
  assert.equal(typeof f.message,'string');assert.equal('code' in f,false);
  for(const key of Object.keys(f))assert.ok(FAILURE.includes(key),`case ${i}: unexpected top-level ${key}`);
 }
 assert.equal(failures[2].detail.version,2);assert.equal(failures[2].detail.path,'state.version');
 assert.equal(failures[6].detail.version,99);assert.equal(failures[6].detail.kind,'scalars');
 assert.equal(failures[7].detail.path,'input');
 assert.equal(failures[0].detail.path.startsWith('state'),true);
 assert.deepEqual(failures[3].values,{a:0});
});

// Nits
test('undo and redo with an empty options object or an undefined where are plain',()=>{
 const m=createModel({values:{a:0}});
 m.edit('a',1);m.edit('a',2);
 assert.equal(m.undo({}).outcome,'applied');assert.equal(m.values.a,1);
 assert.equal(m.undo({where:undefined}).outcome,'applied');assert.equal(m.values.a,0);
 assert.equal(m.redo({}).outcome,'applied');assert.equal(m.redo({where:undefined}).outcome,'applied');assert.equal(m.values.a,2);
 assert.throws(()=>m.undo({wher:()=>true}),/where/);
 assert.throws(()=>m.undo({where:null}),/where/);
});

test('a where predicate cannot change the model',()=>{
 const m=createModel({values:{a:0}});
 m.edit('a',1);
 assert.throws(()=>m.undo({where:()=>{m.edit('a',100);return true;}}),/Cannot mutate/);
 assert.throws(()=>m.canUndoWhere(()=>{m.clearHistory();return true;}),/Cannot mutate/);
 assert.equal(m.values.a,1);assert.equal(m.undo({where:{path:'a'}}).outcome,'applied','the guard is released');
});

test('readValues names a malformed state',()=>{
 for(const bad of [{snapshot:{kind:'layout'}},{snapshot:{kind:'scalars'}},{snapshot:{values:5}},{snapshot:{nodes:{}}},{}]){
  assert.throws(()=>readValues(bad),error=>error instanceof TypeError&&/state/i.test(error.message),JSON.stringify(bad));
 }
 assert.deepEqual(readValues(createState({kind:'scalars',values:{a:1}}).state),{a:1});
});

test('a batch name and nested names are accepted by the core',()=>{
 const {state}=createState({kind:'scalars',values:{a:0}});
 const done=reduce(state,{type:'batch',name:'Move a',commands:[{type:'edit',target:'a',value:3}]});
 assert.equal(done.ok,true);assert.equal(readValues(done.state).a,3);
});

test('a bound snap cannot flip an accepted edit to infeasible under a large coefficient',()=>{
 const m=createModel({values:{a:0.5,big:0},bounds:{a:{min:0,max:1}}});
 assert.ok(m.add(equal(m.refs.big,m.refs.a.times(100000))).ok);
 for(const target of [1,0,0.999999999,1e-9,1]){
  const r=m.edit('a',target);
  assert.ok(r.ok,`${target}: ${r.message}`);
 }
 const p=createPalette({colors:{a:{lightness:.6,chroma:.1,hue:30,alpha:.9},b:{lightness:.5,chroma:.05,hue:200,alpha:1}}});
 assert.ok(p.add(equal(p.refs.b.hue,p.refs.a.hue.times(1000))).ok);
 for(const hue of [10,20,15.3,1/3]){assert.ok(p.edit('a.alpha',1).ok);assert.ok(p.edit('a.hue',hue).ok);}
});
