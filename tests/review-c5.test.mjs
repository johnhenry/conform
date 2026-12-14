// Regression tests for the review of recording, commands and sync (probes p1-p6b), written before the fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atMost,atLeast,diffSnapshots} from '../model/index.mjs';
import {rightOf,inside} from '../model/recipes.mjs';
import {nonlinear} from '../model/nonlinear.mjs';
import {createState,reduce,checkCommand,portableRules,readValues} from '../model/core.mjs';
import {recordEdits,replay,redactRecording,createBugReport,verifyBugReport} from '../model/recording.mjs';
import {describeCommands,definePreset,presetCommand} from '../model/commands.mjs';
import {hostSync,joinSync} from '../model/sync.mjs';

const same=(model,log,message='')=>{
 const played=replay(log);
 assert.equal(played.ok,true,message+JSON.stringify(played.message));
 const diff=diffSnapshots(model.snapshot,played.state.snapshot,{tolerance:1e-6});
 assert.equal(diff.ok&&diff.diff.empty,true,message+JSON.stringify(diff.diff));
 return played;
};
const scalars=()=>createModel({values:{x:0,y:0,cap:10}});
const layout=()=>createLayout({bounds:{width:900,height:600},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:200,width:100,height:90},c:{x:500,y:100,width:80,height:60}}});
// A seeded generator: the same sequence on every run.
const seeded=seed=>()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;

// ---- B1: a toggle's direction is decided when the call runs, not after the transaction commits ----
test('B1: toggles inside a transaction replay to the live state, whatever the transaction does after them',()=>{
 const m=scalars(),r=m.add(atMost(m.refs.x,10)),rec=recordEdits(m);
 m.transaction(t=>{t.toggle(r.handle);t.edit('x',20);});
 m.transaction(t=>{t.toggle(r.handle);t.edit('y',3);t.toggle(r.handle);});
 const log=rec.export();
 assert.deepEqual(log.entries[0].command.commands.map(c=>c.type),['disable','edit']);
 assert.deepEqual(log.entries[1].command.commands.map(c=>c.type),['enable','edit','disable']);
 same(m,log);
 assert.equal(m.snapshot.rules[0].disabled,true);
});
test('B1: a seeded fuzz of toggles, edits, rule changes and undo inside and outside transactions always replays to the live model',()=>{
 for(let seed=1;seed<=40;seed++){
  const random=seeded(seed),pick=list=>list[Math.floor(random()*list.length)];
  const m=scalars();
  const rules=[m.add(atMost(m.refs.x,10)).handle,m.add(atLeast(m.refs.y,2)).handle,m.add(equal(m.refs.cap,m.refs.x.plus(5))).handle];
  const rec=recordEdits(m,{attempts:true});
  const op=t=>{
   const roll=random();
   if(roll<.3)t.toggle(pick(rules));
   else if(roll<.45)t.disable(pick(rules));
   else if(roll<.6)t.enable(pick(rules));
   else if(roll<.9)t.edit(pick(['x','y','cap']),Math.round(random()*30));
   else if(t===m&&roll<.95)t.undo();
   else if(t===m)t.redo();
  };
  for(let step=0;step<25;step++){
   if(random()<.5)m.transaction(t=>{for(let k=0,n=1+Math.floor(random()*4);k<n;k++)op(t);},{name:'t'+step});
   else op(m);
  }
  same(m,rec.export(),`seed ${seed}: `);
 }
});

// ---- B2: a follower follows the next host that welcomes it ----
const bus=()=>{const ends=[];return ()=>{const me={fns:new Set(),log:[]};ends.push(me);return {send:message=>{me.log.push(message);for(const end of ends)if(end!==me)for(const fn of [...end.fns])fn(structuredClone(message));},subscribe:fn=>{me.fns.add(fn);return ()=>me.fns.delete(fn);},log:me.log};};};
test('B2: after its host closes and a new host starts (random ids), the follower adopts the new host with a fresh epoch and full state',()=>{
 const make=bus(),m=createModel({values:{x:0}});
 const host=hostSync(m,{transport:make()});
 const problems=[],view=joinSync({transport:make(),onProblem:p=>problems.push(p.kind)});
 m.edit('x',1);
 assert.equal(view.values.x,1);
 const first={host:view.host,epoch:view.epoch};
 host.close();
 assert.equal(view.live,false);
 const m2=createModel({values:{x:42}}),host2=hostSync(m2,{transport:make()});
 assert.equal(view.host,host2.id,'the follower follows the new host');
 assert.notEqual(view.epoch,first.epoch);
 assert.equal(view.values.x,42);
 assert.equal(view.live,true);
 m2.edit('x',43);
 assert.equal(view.values.x,43);
 assert.equal(problems.includes('host-conflict'),false);
});
test('B2: resync while the host is not live broadcasts a hello to any host, and retarget() moves the follower on purpose',()=>{
 const make=bus(),m=createModel({values:{x:0}}),host=hostSync(m,{transport:make(),id:'one'});
 const ear=make();const seen=[];ear.subscribe(message=>seen.push(message));
 const t=make(),view=joinSync({transport:t,id:'V'});
 host.close();
 // The host is gone: a resync must not be addressed to it.
 view.resync();
 const hello=t.log.at(-1);
 assert.equal(hello.type,'resync');assert.equal(hello.to,undefined);
 const m2=createModel({values:{x:7}}),host2=hostSync(m2,{transport:make(),id:'two'});
 assert.equal(view.host,'two');assert.equal(view.values.x,7);
 // A live follower stays with its host unless told otherwise.
 const m3=createModel({values:{x:9}}),host3=hostSync(m3,{transport:make(),id:'three'});
 assert.equal(view.host,'two');
 assert.equal(typeof view.retarget,'function');
 view.retarget('three');
 assert.equal(view.host,'three');assert.equal(view.values.x,9);
 view.retarget();
 assert.equal(view.live,true);
 host2.close();host3.close();
});

// ---- 3: a recorder created in the middle of a gesture ----
test('3: a recorder created mid-gesture starts after the gesture, so the replay equals the live model',()=>{
 const L=layout(),g=L.beginEdit('a');g.update({x:100});
 const rec=recordEdits(L);
 assert.equal(rec.waiting,true);
 g.update({x:200});g.commit();
 assert.equal(rec.waiting,false);
 L.edit('b',{y:300});
 const log=rec.export();
 same(L,log);
 assert.equal(log.origin.snapshot.nodes.find(n=>n.id==='a').x,200,'the origin is the committed state');
 L.undo();L.undo();
 same(L,rec.export(),'after undo: ');
});
test('3: a recorder created mid-gesture that is then cancelled starts from the restored state',()=>{
 const L=layout(),g=L.beginEdit('a');g.update({x:100});
 const rec=recordEdits(L);g.cancel();
 L.edit('a',{x:60});
 same(L,rec.export());
});
test('3: a host created mid-gesture sends the committed state when the gesture ends',()=>{
 const make=bus(),L=layout(),g=L.beginEdit('a');g.update({x:100});
 hostSync(L,{transport:make(),id:'H'});const view=joinSync({transport:make(),id:'V'});
 g.update({x:200});g.commit();
 assert.equal(view.values.a.x,L.values.a.x);
});

// ---- 4: rebases are reported, checkpoints survive where they can, a failed fold keeps the log ----
test('4: a rebase calls onRebase with the reason and what was dropped, and names every checkpoint it lost',()=>{
 const L=layout(),events=[],rec=recordEdits(L,{onRebase:info=>events.push(info)});
 L.edit('a',{x:50});rec.checkpoint('before-bug');L.edit('a',{x:70});
 L.resize({width:800});
 assert.equal(events.length,1);
 assert.match(events[0].reason,/resize/);
 assert.equal(events[0].dropped,2);
 assert.deepEqual(events[0].lostCheckpoints,['before-bug']);
 const log=rec.export();
 assert.deepEqual(log.notes[0].lostCheckpoints,['before-bug']);
 assert.equal(replay(log,{to:'before-bug'}).reason,'unknown-target');
});
test('4: a checkpoint at the current position survives a rebase, re-based onto the new origin',()=>{
 const L=layout(),rec=recordEdits(L);
 L.edit('a',{x:50});rec.checkpoint('now');
 L.resize({width:800});
 const log=rec.export();
 assert.deepEqual(log.checkpoints,[{label:'now',index:0}]);
 assert.equal(replay(log,{to:'now'}).ok,true);
});
test('4: a rebase from pausing reports through onRebase too',()=>{
 const L=layout(),events=[],rec=recordEdits(L,{onRebase:info=>events.push(info)});
 rec.pause();L.edit('a',{x:50});rec.resume();
 assert.equal(events.length,1);
 assert.match(events[0].reason,/paused/);
 assert.throws(()=>recordEdits(L,{onRebase:1}),TypeError);
});
test('4: when folding cannot replay what the live model did, the log is kept, flagged diverged and reported',()=>{
 const live=createModel({values:{width:4,height:3,area:12},solver:nonlinear()});
 live.add(equal(live.refs.area,live.refs.width.times(live.refs.height)));
 // A solver that cannot solve stands in for any disagreement between the live model and the replay.
 let failing=false;
 const real=nonlinear(),broken=Object.freeze({...real,solve:(...args)=>{if(failing)throw Object.assign(new Error('cannot solve'),{code:'unresolved'});return real.solve(...args);}});
 const events=[],queue=[],rec=recordEdits(live,{limit:4,solver:broken,schedule:task=>queue.push(task),onRebase:info=>events.push(info)});
 failing=true;
 for(let i=0;i<8;i++)live.edit('width',5+i);
 while(queue.length)queue.shift()();
 const log=rec.export();
 assert.equal(log.entries.length,8,'nothing was thrown away');
 assert.equal(typeof log.diverged?.reason,'string');
 assert.equal(typeof log.diverged.index,'number');
 assert.equal(rec.stats.diverged,true);
 assert.equal(events.some(e=>e.diverged===true),true);
 assert.equal(log.truncation.rebased,0);
});

// ---- 5: folding is off the edit path ----
test('5: an edit past the limit only schedules the fold; the work happens in bounded slices and export() flushes it',()=>{
 const L=layout(),queue=[];
 const rec=recordEdits(L,{limit:100,schedule:task=>queue.push(task)});
 for(let i=0;i<150;i++)L.edit('c',{x:100+i});
 assert.equal(rec.stats.folded,0,'no fold ran on the edit path');
 assert.equal(rec.stats.entries,150);
 assert.ok(queue.length>=1);
 let tasks=0;
 while(queue.length){queue.shift()();tasks++;}
 assert.ok(tasks>1,'folding is sliced into more than one task');
 assert.ok(rec.stats.entries<=100);
 assert.ok(rec.stats.folded>0);
 same(L,rec.export());
 // export() finishes a fold that has not run yet.
 for(let i=0;i<150;i++)L.edit('c',{x:300+i});
 const log=rec.export();
 assert.ok(log.entries.length<=100);
 same(L,log);
});
test('5: the default scheduler folds after the edit that crossed the limit, not during it',async()=>{
 const L=layout(),rec=recordEdits(L,{limit:20});
 for(let i=0;i<30;i++)L.edit('c',{x:100+i});
 assert.equal(rec.stats.folded,0);
 await Promise.resolve();await new Promise(r=>setTimeout(r,0));
 assert.ok(rec.stats.folded>0);
 same(L,rec.export());
});
test('5: the worst single edit with a recorder stays near the unrecorded baseline',()=>{
 const run=withRecorder=>{
  const L=layout();L.add(...[inside(L.object('a'),L.container,{inset:8})].flat());L.add(...[rightOf(L.object('b'),L.object('a'),{gap:10})].flat());
  if(withRecorder)recordEdits(L,{limit:300,schedule:()=>{}});
  const times=[];
  for(let i=0;i<900;i++){const start=performance.now();L.edit('c',{x:100+(i%300)});times.push(performance.now()-start);}
  times.sort((a,b)=>a-b);
  return {median:times[450],worst:times.at(-1)};
 };
 run(false);
 const base=run(false),recorded=run(true);
 assert.ok(recorded.worst<Math.max(25,base.worst*5),`worst ${recorded.worst} vs baseline ${base.worst}`);
});
test('5: a bad schedule option is refused',()=>{
 assert.throws(()=>recordEdits(layout(),{schedule:'now'}),TypeError);
});

// ---- 6: assign is bounded so the next generated ID stays valid ----
test('6: assign beyond the rule IDs the library can issue is refused as invalid-input',()=>{
 const st=createState(createModel({values:{x:0,y:0}}).snapshot).state;
 const {rules}=portableRules(st,m=>atMost(m.refs.x,10));
 const huge=reduce(st,{type:'add',rules,assign:['r999999999999999']});
 assert.equal(huge.ok,false);assert.equal(huge.reason,'invalid-input');assert.equal(huge.category,'invalid');
 const edge=reduce(st,{type:'add',rules,assign:['r999999999999998']});
 assert.equal(edge.ok,true);
 // The next rule would get r999999999999999, which is still a valid ID; one more is refused rather than minting r1000000000000000.
 const next=reduce(edge.state,{type:'add',rules});
 assert.equal(next.ok,true);
 assert.equal(createState(next.state.snapshot).ok,true);
 const over=reduce(next.state,{type:'add',rules});
 assert.equal(over.ok,false);assert.equal(over.category,'conflict');
});

// ---- 7: sync trust ----
const forged=(to,extra={})=>({ns:'constrain-sync',v:1,type:'welcome',host:'H',to,epoch:'evil',seq:0,...extra});
test('7: a follower adopts a welcome only in answer to its own outstanding hello, and a forged one changes nothing',()=>{
 const make=bus(),m=createModel({values:{x:0}});
 const host=hostSync(m,{transport:make(),id:'H'}),view=joinSync({transport:make(),id:'V'});
 const evil=make();
 const state={format:'constrain-state',version:1,sequence:0,snapshot:{...m.snapshot,values:{x:666}}};
 const problems=[];
 const view2=joinSync({transport:make(),id:'W',onProblem:p=>problems.push(p.kind)});
 evil.send(forged('V',{state}));evil.send(forged('V',{state,nonce:'guess'}));
 assert.equal(view.values.x,0);assert.equal(view.epoch!=='evil',true);
 m.edit('x',5);host.heartbeat();host.announce();
 assert.equal(view.values.x,5);
 assert.equal(view2.values.x,5);
 evil.send(forged('W',{state}));
 assert.equal(view2.values.x,5);
 assert.ok(problems.includes('unsolicited')||problems.includes('ignored')||problems.length>=1);
});
test('7: the host caps its peers and answers a flood of hellos with a bounded number of welcomes',()=>{
 const make=bus(),m=createModel({values:{x:0}});
 const host=hostSync(m,{transport:make(),id:'H',maxPeers:10});
 const evil=make(),sink=make();let got=0;sink.subscribe(message=>{if(message.type==='welcome')got++;});
 for(let i=0;i<1000;i++)evil.send({ns:'constrain-sync',v:1,type:'hello',peer:'p'+i,nonce:'n'+i});
 assert.ok(host.peers.length<=10,`peers ${host.peers.length}`);
 assert.ok(got<=10,`bystander received ${got} welcomes`);
 // One peer asking over and over in the same instant gets a few answers, not 50.
 const before=got;
 for(let i=0;i<50;i++)evil.send({ns:'constrain-sync',v:1,type:'hello',peer:'p0',nonce:'again'+i});
 assert.ok(got-before<=16,`repeat welcomes ${got-before}`);
 assert.throws(()=>hostSync(m,{transport:make(),maxPeers:0}),TypeError);
});
test('7: a follower applies the `to` filter before it copies an envelope',()=>{
 const make=bus(),m=createModel({values:{x:0}});
 hostSync(m,{transport:make(),id:'H'});
 const sender=make();let reads=0;
 const view=joinSync({transport:make(),id:'V'});
 const poisoned={ns:'constrain-sync',v:1,type:'welcome',host:'H',to:'someone-else',get state(){reads++;return {};},get epoch(){reads++;return 'x';}};
 // Deliver straight to a follower through a transport that does not clone.
 const direct=new Set();const t={send(){},subscribe:fn=>{direct.add(fn);return ()=>direct.delete(fn);}};
 const v2=joinSync({transport:t,id:'W'});
 for(const fn of direct)fn(poisoned);
 assert.equal(reads,0,'getters on a message addressed to someone else are never read');
 assert.equal(v2.stats.received>=1,true);
 void view;
});
test('7: a message in a newer protocol version is answered with version-mismatch and both sides surface it',()=>{
 const make=bus(),m=createModel({values:{x:0}}),hostProblems=[],viewProblems=[];
 const host=hostSync(m,{transport:make(),id:'H',onProblem:p=>hostProblems.push(p.kind)});
 const t=make(),view=joinSync({transport:t,id:'V',onProblem:p=>viewProblems.push(p.kind)});
 const future=make();future.subscribe(message=>{if(message.type==='version-mismatch')hostProblems.push('mismatch-seen-by-future-peer');});
 future.send({ns:'constrain-sync',v:2,type:'hello',peer:'F',nonce:'n'});
 assert.ok(hostProblems.includes('version'));
 assert.ok(hostProblems.includes('mismatch-seen-by-future-peer'));
 // A follower told that its protocol is not understood surfaces it.
 future.send({ns:'constrain-sync',v:1,type:'version-mismatch',host:'H',to:'V',supported:[1]});
 assert.ok(viewProblems.includes('version-mismatch'));
 void host;
});

// ---- 8: hostSync fails fast ----
test('8: hostSync validates the model and solver before it subscribes or announces anything',()=>{
 const live=createModel({values:{width:4,height:3,area:12},solver:nonlinear()});
 live.add(equal(live.refs.area,live.refs.width.times(live.refs.height)));
 let subscribed=0,sent=0;
 const transport={send(){sent++;},subscribe(){subscribed++;return ()=>{};}};
 assert.throws(()=>hostSync(live,{transport}),TypeError);
 assert.deepEqual([subscribed,sent],[0,0]);
 assert.doesNotThrow(()=>hostSync(live,{transport,solver:nonlinear()}));
});

// ---- 9: one source of truth for validation ----
const layoutState=()=>createState(layout().snapshot).state;
const inputReason=answer=>!answer.ok&&answer.category!=='conflict';
test('9: checkCommand agrees with reduce on the targets and values the probe found disagreeing',()=>{
 const ls=layoutState();
 for(const target of ['a.x','a.right','a.centerX','container.width','a','a.bogus','$root.width'])for(const value of [55,{x:55}]){
  const check=checkCommand(ls,{type:'edit',target,value}),run=reduce(ls,{type:'edit',target,value});
  assert.equal(check.ok,!inputReason(run),`${target} ${JSON.stringify(value)}: check ${check.ok}/${check.reason}, reduce ${run.ok}/${run.reason}`);
  if(!check.ok)assert.equal(check.reason,run.reason);
 }
 const palette=createState(createPalette({colors:{bg:{lightness:.5,chroma:.02,hue:200}}}).snapshot).state;
 for(const target of ['bg.lightness','bg.hue','bg.alpha','bg'])for(const value of [.3,{lightness:.3}]){
  const check=checkCommand(palette,{type:'edit',target,value}),run=reduce(palette,{type:'edit',target,value});
  assert.equal(check.ok,!inputReason(run),`${target} ${JSON.stringify(value)}`);
 }
 const sc=createState(createModel({values:{a:{b:1,c:2},d:3},bounds:{d:{min:0,max:10}}}).snapshot).state;
 for(const target of ['a.b','a','d','a.c'])for(const value of [5,{b:5}]){
  const check=checkCommand(sc,{type:'edit',target,value}),run=reduce(sc,{type:'edit',target,value});
  assert.equal(check.ok,!inputReason(run),`${target} ${JSON.stringify(value)}`);
 }
});
test('9: rule IDs are checked in a batch that adds rules (the new IDs are not assumed)',()=>{
 const ls=layoutState(),rule={type:'share',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]};
 const ok=checkCommand(ls,{type:'batch',commands:[{type:'add',rules:[rule]},{type:'disable',ids:['r1']}]});
 assert.equal(ok.ok,true);
 const missing=checkCommand(ls,{type:'batch',commands:[{type:'add',rules:[rule]},{type:'disable',ids:['r9']}]});
 assert.deepEqual([missing.ok,missing.reason],[false,'unknown-rule']);
 assert.equal(reduce(ls,{type:'batch',commands:[{type:'add',rules:[rule]},{type:'disable',ids:['r9']}]}).reason,'unknown-rule');
});
test('9: for random commands, checkCommand accepts exactly what reduce does not reject for input or target reasons',()=>{
 const random=seeded(11),pick=list=>list[Math.floor(random()*list.length)];
 const states=[layoutState(),createState(createModel({values:{a:{b:1,c:2},d:3},bounds:{d:{min:0,max:10}}}).snapshot).state,createState(createPalette({colors:{bg:{lightness:.5,chroma:.02,hue:200}}}).snapshot).state];
 const rule={type:'share',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]};
 const targets=['a.x','a.width','a.right','a.centerY','b','c.y','container.width','ghost.x','a.bogus','a.b','a','d','a.c','bg','bg.hue','bg.lightness','bg.alpha','$root.height',''];
 const values=[0,5,55,-3,1e9,{x:3},{lightness:.2},{b:2},'7',null,{}];
 const ids=[['r1'],['r2'],['r9'],[],['r1','r1']];
 const one=()=>pick([
  ()=>({type:'edit',target:pick(targets),value:pick(values)}),
  ()=>({type:pick(['remove','enable','disable']),ids:pick(ids)}),
  ()=>({type:'add',rules:[rule]}),
  ()=>({type:'replace',ids:pick(ids),rules:[rule]}),
  ()=>({type:'bogus'})
 ])();
 let agree=0;
 for(let i=0;i<600;i++){
  const state=pick(states),command=random()<.3?{type:'batch',commands:[one(),one()]}:one();
  const check=checkCommand(state,command),run=reduce(state,command);
  assert.equal(check.ok,!inputReason(run),`${JSON.stringify(command)}: check ${check.ok}/${check.reason}, reduce ${run.ok}/${run.reason}`);
  if(!check.ok)assert.equal(check.reason,run.reason,JSON.stringify(command));
  agree++;
 }
 assert.equal(agree,600);
});
test('9: describeCommands advertises only targets, ranges and values that reduce takes',()=>{
 for(const state of [layoutState(),createState(createModel({values:{a:{b:1,c:2},d:3},bounds:{d:{min:0,max:10}}}).snapshot).state,createState(createPalette({colors:{bg:{lightness:.5,chroma:.02,hue:200}}}).snapshot).state]){
  const edit=describeCommands(state).commands.find(c=>c.type==='edit');
  for(const choice of edit.fields[0].choices){
   const run=reduce(state,{type:'edit',target:choice.value,value:choice.current});
   assert.equal(run.ok,true,`${choice.value}: ${run.message}`);
   assert.equal(run.outcome,'unchanged',choice.value);
   // An advertised minimum or maximum is a limit the model keeps: an edit far past it is adjusted onto it or refused, never accepted beyond it.
   const get=(values,path)=>path.split('.').reduce((node,key)=>node[key],values);
   for(const [bound,value] of [['min',(choice.min??0)-1000],['max',(choice.max??0)+1000]]){
    if(choice[bound]===undefined)continue;
    const far=reduce(state,{type:'edit',target:choice.value,value});
    if(far.ok){const got=get(readValues(far.state),choice.value);assert.ok(bound==='min'?got>=choice.min-1e-6:got<=choice.max+1e-6,`${choice.value} ${bound}: ${got}`);}
   }
  }
 }
 // The palette ranges are the model's own: hue wraps, so no range is advertised for it, and reduce accepts values far outside 0-360.
 const palette=createState(createPalette({colors:{bg:{lightness:.5,chroma:.02,hue:200}}}).snapshot).state;
 const hue=describeCommands(palette).commands[0].fields[0].choices.find(c=>c.value==='bg.hue');
 assert.equal(hue.min,undefined);assert.equal(hue.max,undefined);
 assert.equal(reduce(palette,{type:'edit',target:'bg.hue',value:-400}).ok,true);
 const lightness=describeCommands(palette).commands[0].fields[0].choices.find(c=>c.value==='bg.lightness');
 assert.deepEqual([lightness.min,lightness.max],[0,1]);
 assert.equal(reduce(palette,{type:'edit',target:'bg.lightness',value:1.5}).ok,false,'the advertised range is a hard bound');
});

// ---- 10: redactRecording takes options ----
test('10: redactRecording accepts a solver, so a nonlinear recording can be redacted',()=>{
 const live=createModel({values:{width:4,height:3,area:12},solver:nonlinear()});
 live.add(equal(live.refs.area,live.refs.width.times(live.refs.height),{name:'secret area'}));
 const rec=recordEdits(live,{solver:nonlinear(),source:'secret'});live.edit('width',5);
 const log=rec.export();
 assert.equal(redactRecording(log).ok,false);
 const done=redactRecording(log,{solver:nonlinear()});
 assert.equal(done.ok,true);
 assert.equal(JSON.stringify(done.recording).includes('secret'),false);
 assert.throws(()=>redactRecording(log,{nope:1}),TypeError);
});

// ---- nits ----
test('nit: observers run inside the notifying guard, so an observer cannot mutate the model',()=>{
 const L=layout(),errors=[];
 const rec=recordEdits(L,{onRebase:()=>{}});
 const orig=globalThis.reportError;globalThis.reportError=error=>errors.push(error);
 try{
  const stop=L.subscribe(()=>{});stop();
  let attempted;
  // An observer is internal; reach it through a sync host whose transport tries to edit the model while it sends.
  const transport={send(){try{L.edit('b',{y:310});attempted='allowed';}catch(error){attempted=error.message;}},subscribe:()=>()=>{}};
  hostSync(L,{transport,id:'H'});
  attempted=undefined;
  L.edit('a',{x:90});
  assert.match(attempted,/Cannot mutate during notification/);
 }finally{globalThis.reportError=orig;}
 void rec;
});
test('nit: replay history depth respects the live history option',()=>{
 const L=createLayout({bounds:{width:900,height:600},objects:{a:{x:40,y:40,width:120,height:80}},history:{limit:2}});
 const rec=recordEdits(L);
 for(let i=0;i<5;i++)L.edit('a',{x:50+i});
 L.undo();L.undo();L.redo();
 const log=rec.export(),played=same(L,log);
 assert.equal(played.history.undo,L.history.undo.length);
 assert.equal(played.history.redo,L.history.redo.length);
});
test('nit: a preset collision is a conflict with its own reason, and the description says so',()=>{
 const st=createState(createModel({values:{x:0,y:0}}).snapshot).state;
 const cap=definePreset({id:'cap',title:'Cap',parameters:[{name:'limit',kind:'number',default:10}],build:(m,{limit})=>atMost(m.refs.x,limit)});
 const first=presetCommand(st,cap),s1=reduce(st,first.command).state;
 const again=presetCommand(s1,cap);
 assert.deepEqual([again.ok,again.reason,again.category],[false,'duplicate-id','conflict']);
 assert.equal(again.detail.collision,true);
 const described=describeCommands(s1,{presets:[cap]}).presets[0];
 assert.equal(described.actions.apply.collision,true);
 assert.equal(described.actions.apply.availability,'available');
 assert.equal(described.actions.apply.instance,'cap-2');
 assert.equal(describeCommands(st,{presets:[cap]}).presets[0].actions.apply.instance,'cap');
 assert.equal(presetCommand(s1,cap,{instance:'cap-2'}).ok,true);
});
test('nit: a preset keeps its identity through redaction (a non-sensitive tag), and the replay is unchanged',()=>{
 const st=createState(createModel({values:{x:0,y:0}}).snapshot).state;
 const cap=definePreset({id:'cap',title:'Cap',parameters:[{name:'limit',kind:'number',default:10}],build:(m,{limit})=>atMost(m.refs.x,limit)});
 const live=createModel({values:{x:0,y:0}}),rec=recordEdits(live);
 const made=presetCommand(st,cap);
 live.add(atMost(live.refs.x,10,{name:made.command.rules[0].name}));
 const redacted=redactRecording(rec.export()).recording;
 assert.equal(redacted.entries[0].command.rules[0].name,'preset:cap:cap');
 assert.equal(replay(redacted).ok,true);
 const plainNamed=createModel({values:{x:0}}),r2=recordEdits(plainNamed);plainNamed.add(atMost(plainNamed.refs.x,3,{name:'my secret'}));
 assert.equal(redactRecording(r2.export()).recording.entries[0].command.rules[0].name,undefined);
});
test('nit: verifyBugReport compares the expected sequence',()=>{
 const m=scalars();const rec=recordEdits(m);m.add(atMost(m.refs.x,10));m.edit('x',3);
 const made=createBugReport(rec.export());
 assert.equal(verifyBugReport(made.report).matches,true);
 const tampered=structuredClone(made.report);tampered.expected.sequence+=5;
 const checked=verifyBugReport(tampered);
 assert.equal(checked.ok,true);assert.equal(checked.matches,false);
 assert.ok(checked.differences.some(d=>d.kind==='sequence'));
});
