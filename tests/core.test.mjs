import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createLayout,createModel,createPalette,equal,atMost,atLeast} from '../model/index.mjs';
import {nonlinear} from '../model/nonlinear.mjs';
import {alignLeft,alignCenterX,rightOf,inside,matchSize} from '../model/recipes.mjs';
import {createState,reduce,portableRules,readValues} from '../model/core.mjs';

const near=(a,b,path='')=>{
 if(typeof a==='number'&&typeof b==='number')return assert.ok(Math.abs(a-b)<1e-6,`${path}: ${a} != ${b}`);
 if(a&&typeof a==='object'){assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);for(const k of Object.keys(a))near(a[k],b[k],path+'.'+k);return;}
 assert.equal(a,b,path);
};
const deepFreeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(deepFreeze);Object.freeze(value);}return value;};

const layoutOptions={bounds:{width:700,height:400},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:200,width:100,height:90},c:{x:500,y:100,width:80,height:60}}};
const descriptors={
 layout:{kind:'layout',...layoutOptions},
 scalars:{kind:'scalars',values:{start:0,end:10,duration:10,cap:30},bounds:{start:{min:0}}},
 palette:{kind:'palette',colors:{base:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210}}}
};
const live={
 layout:()=>createLayout({...layoutOptions,history:false}),
 scalars:()=>createModel({values:{start:0,end:10,duration:10,cap:30},bounds:{start:{min:0}},history:false}),
 palette:()=>createPalette({colors:descriptors.palette.colors,history:false})
};

// One scenario, written once, run against the instance API and the pure core.
// `build` makes live rules from a model; the pure side carries the same rules as portable data.
const scenarios={
 layout:[
  {add:'chain',build:m=>[alignLeft([m.object('a'),m.object('b')]),rightOf(m.object('c'),m.object('a'),{gap:24})]},
  {edit:['a',{x:100}]},
  {edit:['b.width',150]},
  {edit:['a',{x:5000}]},                                    // adjusted by the container
  {add:'too-wide',build:m=>[equal(m.object('a').width,5000)],rejected:true},
  {batch:[{edit:['c',{y:10}]},{add:'too-wide',build:m=>[equal(m.object('a').width,5000)]}],rejected:true},
  {batch:[{edit:['c',{y:150}]},{add:'matching',build:m=>matchSize([m.object('a'),m.object('b')],{dimension:'height'})}]},
  {disable:'chain'},
  {edit:['a',{x:20}]},
  {enable:'chain'},
  {replace:['chain','swap'],build:m=>alignCenterX([m.object('a'),m.object('b')])},
  {edit:['a',{width:200,height:100},{preserve:'right'}]},
  {remove:'matching'},
  {edit:['nobody',{x:3}],rejected:true},
  {remove:'ghost',rejected:true}
 ],
 scalars:[
  {add:'sum',build:m=>[equal(m.refs.duration,m.refs.end.minus(m.refs.start))]},
  {add:'limit',build:m=>[atMost(m.refs.duration,30,{name:'Clip limit'})]},
  {edit:['duration',25]},
  {edit:['duration',45]},                                   // adjusted by the limit
  {add:'conflict',build:m=>[atLeast(m.refs.duration,100)],rejected:true},
  {batch:[{disable:'limit'},{edit:['duration',45]}]},
  {edit:['start',-5]},                                      // bound makes it adjusted
  {enable:'limit'},
  {remove:'sum'},
  {edit:['missing',1],rejected:true}
 ],
 palette:[
  {add:'complement',build:m=>[equal(m.color('accent').hue,m.color('base').hue.plus(180))]},
  {edit:['base',{hue:100}]},
  {edit:['accent.chroma',.5],rejected:true},               // gamut
  {edit:['base',{chroma:.06,lightness:.7}]}
 ]
};

const execute=(kind,steps,{checkIds=true}={})=>{
 const model=live[kind]();
 let state=createState(descriptors[kind]).state;
 const handles={},ids={};
 const stepOn=(m,step)=>{
  if(step.edit)return m.edit(...step.edit);
  if(step.add)return m.add(...[step.build(m)].flat(Infinity));
  if(step.replace)return m.replace(handles[step.replace[0]],...[step.build(m)].flat(Infinity));
  if(step.remove)return m.remove(handles[step.remove]??step.remove);
  if(step.enable)return m.enable(handles[step.enable]);
  if(step.disable)return m.disable(handles[step.disable]);
 };
 const command=(s,step)=>{
  if(step.edit)return {type:'edit',target:step.edit[0],value:step.edit[1],...(step.edit[2]?{options:step.edit[2]}:{})};
  if(step.add||step.replace){
   const {rules}=portableRules(s,step.build);
   return step.add?{type:'add',rules}:{type:'replace',ids:ids[step.replace[0]],rules};
  }
  const name=step.remove??step.enable??step.disable;
  return {type:step.remove?'remove':step.enable?'enable':'disable',ids:ids[name]??[name]};
 };
 const compare=(a,b,label)=>{
  assert.equal(b.ok,a.ok,label);assert.equal(b.outcome,a.outcome,label);
  if(!a.ok){assert.equal(b.reason,a.reason,label);assert.equal(b.category,a.category,label);}
  near(a.edits??[],b.edits??[],label+' edits');
  near(a.values,b.values,label+' values');
 };
 steps.forEach((step,index)=>{
  const label=`${kind} step ${index}`;
  const before=structuredClone(state);
  let expected,pure;
  if(step.batch){
   const made=[];
   expected=model.transaction(m=>{for(const sub of step.batch){const r=stepOn(m,sub);if(r.handle)made.push([sub.add,r.handle]);if(!r.ok)return;}});
   const subs=[];
   for(const sub of step.batch)subs.push(command(state,sub));
   pure=reduce(state,{type:'batch',commands:subs});
   if(pure.ok){let at=0;for(const [name,handle] of made){handles[name]=handle;ids[name]=pure.ids.slice(at,at+handle.ids.length);at+=handle.ids.length;}}
   // Simulation parity: the instance simulation of the same batch gives the same answer as the pure reduce on the same state.
   assert.equal(pure.ok,expected.ok,label);
  }else{
   const simulated=model.clone().simulate(m=>{const r=stepOn(m,step);if(!r.ok)return;});
   expected=stepOn(model,step);
   pure=reduce(state,command(state,step));
   compare(simulated,pure,label+' simulate');
  }
  compare(expected,pure,label);
  if(step.rejected)assert.equal(pure.ok,false,label);
  assert.deepEqual(state,before,label+': the input state is never mutated');
  if(pure.ok===false)assert.equal(pure.state,state,label+': a rejection returns the same state');
  if(pure.ok&&(step.add||step.replace)){
   handles[step.add??step.replace[1]]=expected.handle;ids[step.add??step.replace[1]]=pure.ids;
   if(checkIds)assert.deepEqual(pure.ids,[...expected.handle.ids],label+' ids');
  }
  state=pure.state;
  near(model.values,readValues(state),label+' state values');
 });
 return {model,state};
};

for(const kind of ['layout','scalars','palette']){
 test(`${kind}: the pure core matches the instance API, simulate and rollback command for command`,()=>{
  const steps=scenarios[kind];
  const {model,state}=execute(kind,steps,{checkIds:!steps.some(s=>s.rejected&&s.add||s.batch)});
  // Rules end up the same, apart from IDs: the instance burns an ID on a rejected add, the core never does.
  const strip=rules=>rules.map(({id,...rule})=>rule);
  near(strip(model.rules),strip(state.snapshot.rules));
  near(model.values,readValues(state));
 });
}

test('IDs in a run without rejections are identical to the instance',()=>{
 const steps=scenarios.scalars.filter(s=>!s.rejected&&!s.batch&&!(s.edit&&s.edit[0]==='start'));
 const {model,state}=execute('scalars',steps);
 assert.deepEqual(model.rules.map(r=>r.id),state.snapshot.rules.map(r=>r.id));
 assert.equal(state.sequence,3-1);
});

test('a state is JSON and a rejected add never burns an ID',()=>{
 let {state}=createState(descriptors.scalars);
 assert.deepEqual(state,JSON.parse(JSON.stringify(state)));
 const {rules}=portableRules(state,m=>equal(m.refs.start,-5));
 const refused=reduce(state,{type:'add',rules});
 assert.equal(refused.ok,false);assert.equal(refused.state,state);
 const {rules:fine}=portableRules(state,m=>equal(m.refs.duration,m.refs.end.minus(m.refs.start)));
 state=reduce(state,{type:'add',rules:fine}).state;
 assert.deepEqual(state.snapshot.rules.map(r=>r.id),['r1']);
 // A removed ID is not reused even though the snapshot no longer contains it.
 state=reduce(state,{type:'remove',ids:['r1']}).state;
 assert.equal(state.sequence,1);
 const again=reduce(state,{type:'add',rules:fine});
 assert.deepEqual(again.ids,['r2']);
 // Stale IDs from before are refused, not retargeted.
 assert.equal(reduce(again.state,{type:'remove',ids:['r1']}).reason,'unknown-rule');
});

test('inputs are never changed and evaluation has no effects',()=>{
 const {state}=createState(descriptors.layout);
 const {rules}=portableRules(state,m=>inside(m.object('a'),m.container,{inset:20}));
 const command=deepFreeze({type:'batch',commands:[{type:'add',rules},{type:'edit',target:'a',value:{x:-100}}]});
 deepFreeze(state);
 const trapped=['setTimeout','setInterval','setImmediate','queueMicrotask','fetch'].map(name=>[name,globalThis[name]]);
 let calls=0;
 for(const [name] of trapped)globalThis[name]=()=>{calls++;};
 const warnings=[];const originalReport=globalThis.reportError,originalError=console.error;globalThis.reportError=e=>warnings.push(e);console.error=(...a)=>warnings.push(a);
 let result;
 try{result=reduce(state,command,{context:true});}finally{for(const [name,fn] of trapped)globalThis[name]=fn;globalThis.reportError=originalReport;console.error=originalError;}
 assert.equal(calls,0);assert.deepEqual(warnings,[]);
 assert.ok(result.ok);assert.equal(result.outcome,'adjusted');
 assert.ok(result.change.diff.paths.includes('a.x'));
 assert.notEqual(result.state,state);
 assert.equal(readValues(result.state).a.x,20+0);
 assert.ok(Object.isFrozen(state)&&Object.isFrozen(command));
 // The result owns its data: editing it cannot reach the input or a later result.
 result.state.snapshot.nodes[0].x=999;
 assert.equal(state.snapshot.nodes[0].x,40);
});

test('batches are atomic and name the failing command',()=>{
 const {state}=createState(descriptors.scalars);
 const answer=reduce(state,{type:'batch',commands:[
  {type:'edit',target:'duration',value:12},
  {type:'edit',target:'nope',value:1},
  {type:'edit',target:'cap',value:5}
 ]});
 assert.equal(answer.ok,false);assert.equal(answer.reason,'unknown-target');assert.equal(answer.category,'missing');
 assert.deepEqual(answer.detail,{index:1});
 assert.equal(answer.state,state);assert.equal(answer.values.duration,10);
 const ok=reduce(state,{type:'batch',commands:[{type:'edit',target:'duration',value:12},{type:'batch',commands:[{type:'edit',target:'cap',value:5}]}]});
 assert.ok(ok.ok);assert.equal(ok.values.duration,12);assert.equal(ok.values.cap,5);assert.equal(ok.edits.length,2);
 assert.equal(reduce(state,{type:'edit',target:'duration',value:10}).state,state,'unchanged keeps the same state object');
});

test('diagnose and context are the transaction options, carried through',()=>{
 let {state}=createState(descriptors.scalars);
 const sum=portableRules(state,m=>[equal(m.refs.duration,m.refs.end.minus(m.refs.start)),atMost(m.refs.duration,30,{name:'Cap'})]).rules;
 state=reduce(state,{type:'add',rules:sum}).state;
 const tooBig=portableRules(state,m=>atLeast(m.refs.duration,100,{name:'Floor'})).rules;
 const refused=reduce(state,{type:'add',rules:tooBig},{diagnose:true});
 assert.equal(refused.reason,'infeasible');
 assert.ok(refused.conflict.rules.some(r=>r.name==='Floor'));
 assert.equal(reduce(state,{type:'add',rules:tooBig}).conflict,undefined);
 const planned=reduce(state,{type:'edit',target:'duration',value:45},{context:true});
 assert.equal(planned.outcome,'adjusted');assert.deepEqual(planned.change.context.adjusted,['duration']);
 assert.equal(state.snapshot.values.duration,10,'a simulation changes nothing');
});

test('bad commands, bad states and bad options are reported or thrown by kind',()=>{
 const {state}=createState(descriptors.scalars);
 const cases=[
  [{type:'launch'},'unknown-kind'],
  [{type:'edit',target:'duration'},'invalid-input'],
  [{type:'edit',target:'duration',value:'12'},'invalid-input'],
  [{type:'edit',target:'duration',value:5,extra:1},'invalid-input'],
  [{type:'add',rules:[]},'invalid-input'],
  [{type:'add',rules:[{type:'equal',strength:'required',weight:1,expressions:[{constant:0,terms:{ghost:1}},{constant:0,terms:{}}]}]},'invalid-input'],
  [{type:'add',rules:[{id:'r9',type:'equal',strength:'required',weight:1,expressions:[{constant:0,terms:{cap:1}},{constant:0,terms:{}}]}]},'invalid-input'],
  [{type:'remove',ids:['x1']},'unknown-rule'],[{type:'remove',ids:[]},'invalid-input'],[{type:'remove',ids:[5]},'invalid-input'],
  [{type:'remove',ids:['r7']},'unknown-rule'],
  [{type:'batch',commands:[]},'invalid-input'],
  [()=>{},'invalid-input'],
  [{type:'edit',target:'duration',value:1,get options(){throw new Error('hostile');}},'invalid-input']
 ];
 for(const [index,[command,reason]] of cases.entries()){
  const answer=reduce(state,command);
  assert.equal(answer.ok,false,'case '+index);assert.equal(answer.reason,reason,'case '+index);
  assert.equal(answer.outcome,'rejected');assert.ok(['invalid','missing'].includes(answer.category));
  assert.equal(answer.state,state);assert.deepEqual(answer.values,{start:0,end:10,duration:10,cap:30});
 }
 for(const broken of [null,5,{},{...state,format:'other'},{...state,version:2},{...state,sequence:-1},{...state,snapshot:{...state.snapshot,values:{}}},{...state,extra:true}]){
  const answer=reduce(broken,{type:'edit',target:'cap',value:1});
  assert.equal(answer.ok,false);assert.equal(answer.outcome,'rejected');assert.ok(['malformed','future-version','unknown-kind'].includes(answer.reason),answer.reason);
 }
 assert.equal(reduce({...state,version:2},{type:'edit',target:'cap',value:1}).reason,'future-version');
 assert.equal(reduce({...state,sequence:0,snapshot:{...state.snapshot,rules:[{id:'r4',type:'atMost',strength:'required',weight:1,expressions:[{constant:0,terms:{cap:1}},{constant:100,terms:{}}]}]}},{type:'edit',target:'cap',value:1}).reason,'malformed');
 assert.throws(()=>reduce(state,{type:'edit',target:'cap',value:1},{nope:1}),TypeError);
 assert.throws(()=>reduce(state,{type:'edit',target:'cap',value:1},{solver:{}}),TypeError);
 assert.equal(createState({kind:'blob'}).reason,'unknown-kind');
 assert.equal(createState({kind:'scalars',values:{}}).reason,'invalid-input');
 assert.equal(createState({kind:'scalars',values:{a:1},surprise:1}).reason,'invalid-input');
 assert.equal(createState({version:99,kind:'scalars'}).reason,'future-version');
 assert.equal(createState(null).reason,'malformed');
 assert.throws(()=>readValues(null),TypeError);
});

test('solver injection: a nonlinear state needs the solver at every call',()=>{
 const area={kind:'scalars',values:{width:4,height:3,area:12}};
 assert.equal(createState(area).state.snapshot.solver,undefined,'a plain state carries no solver');
 assert.equal(createState(area,{solver:nonlinear()}).state.snapshot.solver,'nonlinear','a solver given at creation is recorded');
 const {state:plain}=createState(area);
 assert.equal(reduce(plain,{type:'edit',target:'width',value:5},{solver:nonlinear()}).reason,'solver-mismatch','a solver for a snapshot saved without one is refused');
 const live=createModel({values:area.values,solver:nonlinear()});
 live.add(equal(live.refs.area,live.refs.width.times(live.refs.height)));
 const {state}=createState(live.snapshot,{solver:nonlinear()});
 assert.equal(state.snapshot.solver,'nonlinear');
 const missing=reduce(state,{type:'edit',target:'width',value:5});
 assert.equal(missing.ok,false);assert.equal(missing.reason,'missing-solver');assert.equal(missing.category,'missing');
 const solved=reduce(state,{type:'edit',target:'width',value:5},{solver:nonlinear()});
 assert.ok(solved.ok);near(solved.values.area,solved.values.width*solved.values.height);near(solved.values.width,5);
 live.edit('width',5);near(live.values,solved.values);
 // The nonlinear rule can travel as a portable rule too.
 const build=m=>equal(m.refs.area,m.refs.width.times(m.refs.height));
 assert.equal(portableRules(plain,build,{solver:nonlinear()}).ok,false,'a state saved without a solver cannot build nonlinear rules');
 const portable=portableRules(state,build,{solver:nonlinear()});
 assert.ok(portable.ok);assert.ok(portable.rules[0].expressions.some(e=>e.tree));
 assert.equal(portableRules(state,build).reason,'missing-solver');
});

test('determinism: the same state, command and options give identical results every time',()=>{
 const {state}=createState(descriptors.layout);
 const {rules}=portableRules(state,m=>[alignLeft([m.object('a'),m.object('b'),m.object('c')]),inside(m.object('b'),m.container)]);
 const commands=[{type:'add',rules},{type:'edit',target:'a',value:{x:333,width:150}},{type:'edit',target:'c.right',value:2000}];
 const run=()=>{let s=state;const log=[];for(const command of commands){const r=reduce(s,command,{context:true});log.push(r);s=r.state;}return log;};
 const first=run();
 for(let i=0;i<3;i++)assert.deepEqual(run(),first);
 assert.equal(JSON.stringify(run()),JSON.stringify(first),'byte-identical when serialized');
});

// A real worker thread: commands and states cross as structured clone, nothing else is shared.
const worker=new Worker(new URL('./fixtures/core-worker.mjs',import.meta.url));
const call=(message,{timeout=10000}={})=>new Promise((resolve,reject)=>{
 const id=Math.random();
 const timer=setTimeout(()=>reject(new Error('worker timeout')),timeout);
 const listener=reply=>{if(reply.id!==id)return;clearTimeout(timer);worker.off('message',listener);resolve(reply.result);};
 worker.on('message',listener);worker.postMessage({id,...message});
});
test('commands and states cross a worker_threads boundary and give the same answers',async()=>{
 const {state}=createState(descriptors.layout);
 const fromWorker=await call({call:'createState',args:[descriptors.layout]});
 assert.deepEqual(fromWorker,{ok:true,state});
 // Portable rules are made in the worker from a recipe, then shipped as plain data.
 const made=await call({call:'portableRules',args:[state],recipe:'alignLeft'});
 assert.ok(made.ok);
 assert.deepEqual(made,portableRules(state,m=>alignLeft(['a','b'].map(m.object))));
 const commands=[{type:'add',rules:made.rules},{type:'edit',target:'a',value:{x:123}},{type:'batch',commands:[{type:'edit',target:'b',value:{y:50}},{type:'disable',ids:['r1']}]},{type:'edit',target:'a.width',value:9e9}];
 let local=state,remote=state;
 for(const command of commands){
  const here=reduce(local,command,{context:true});
  const there=await call({call:'reduce',args:[remote,JSON.parse(JSON.stringify(command)),{context:true}]});
  assert.deepEqual(there,here);
  local=here.state;remote=there.state;
 }
 assert.deepEqual(remote,local);
 // The nonlinear solver is injected by the worker's own import, never sent.
 const live=createModel({values:{width:4,height:3,area:12},solver:nonlinear()});
 live.add(equal(live.refs.area,live.refs.width.times(live.refs.height)));
 const {state:curved}=createState(live.snapshot,{solver:nonlinear()});
 const noSolver=await call({call:'reduce',args:[curved,{type:'edit',target:'width',value:5}]});
 assert.equal(noSolver.reason,'missing-solver');
 const withSolver=await call({call:'reduce',args:[curved,{type:'edit',target:'width',value:5}],solver:true});
 assert.deepEqual(withSolver,reduce(curved,{type:'edit',target:'width',value:5},{solver:nonlinear()}));
 // A function cannot cross the boundary: the data has to be plain.
 assert.throws(()=>worker.postMessage({command:()=>{}}),/DataCloneError|could not be cloned/);
});

test('reducer example: a plain reducer over states and commands',()=>{
 const reducer=(state,command)=>reduce(state,command).state;
 let {state}=createState({kind:'scalars',values:{width:100,height:50}});
 const {rules}=portableRules(state,m=>equal(m.refs.width,m.refs.height.times(2)));
 const log=[];
 for(const command of [{type:'add',rules},{type:'edit',target:'height',value:80},{type:'edit',target:'width',value:300}]){state=reducer(state,command);log.push(readValues(state));}
 assert.deepEqual(log.map(v=>[v.width,v.height].map(Math.round)),[[100,50],[160,80],[300,150]]);
});

test.after(()=>worker.terminate());
