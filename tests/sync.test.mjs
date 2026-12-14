import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {MessageChannel,BroadcastChannel} from 'node:worker_threads';
import {createLayout,createModel,equal,atMost} from '../model/index.mjs';
import {alignLeft} from '../model/recipes.mjs';
import {readValues} from '../model/core.mjs';
import {hostSync,joinSync,fromPort} from '../model/sync.mjs';

const scalars=()=>createModel({values:{start:0,end:10,duration:10,cap:30}});
const layout=()=>createLayout({bounds:{width:700,height:400},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:200,width:100,height:90}}});

// A fake transport: a hub whose deliveries wait in a queue until the test lets them through, so it can drop, repeat and reorder them.
const hub=()=>{
 const ends=[],queue=[];
 const make=(name)=>{
  const end={name,listeners:new Set(),online:true,sent:0};
  end.transport={
   send:message=>{
    if(!end.online)throw new Error('offline');
    end.sent++;
    for(const other of ends)if(other!==end)queue.push({to:other,message:structuredClone(message)});
   },
   subscribe:listener=>{end.listeners.add(listener);return ()=>end.listeners.delete(listener);}
  };
  ends.push(end);
  return end;
 };
 const deliver=item=>{if(item.to.online)for(const listener of [...item.to.listeners])listener(item.message);};
 return {
  make,queue,
  flush:()=>{for(let guard=0;queue.length&&guard<10000;guard++)deliver(queue.shift());},
  step:()=>{if(queue.length)deliver(queue.shift());},
  drop:index=>queue.splice(index,1)[0],
  duplicate:index=>queue.splice(index,0,{...queue[index],message:structuredClone(queue[index].message)}),
  reorder:()=>queue.reverse()
 };
};
const pair=(model=scalars(),extra={})=>{
 const h=hub(),a=h.make('host'),b=h.make('view');
 const host=hostSync(model,{transport:a.transport,id:'H',...extra.host});
 const view=joinSync({transport:b.transport,id:'V',...extra.view});
 h.flush();
 return {h,a,b,host,view,model};
};
const near=(a,b,path='')=>{
 if(typeof a==='number')return assert.ok(Math.abs(a-b)<1e-6,`${path}: ${a} != ${b}`);
 if(a&&typeof a==='object'){assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);for(const k of Object.keys(a))near(a[k],b[k],path+'.'+k);return;}
 assert.equal(a,b,path);
};
const converged=(view,model)=>near(view.values,model.values);

test('a follower joins with the host state and then follows every committed change',()=>{
 const {h,view,model,host}=pair();
 assert.equal(view.joined,true);
 assert.equal(view.live,true);
 assert.equal(view.host,'H');
 assert.deepEqual(host.peers,['V']);
 converged(view,model);
 const seen=[];
 view.subscribe((state,change)=>seen.push(change.kind));
 model.add(equal(model.refs.duration,model.refs.end.minus(model.refs.start)));
 model.edit('duration',25);
 model.transaction(t=>{t.edit('start',2);t.edit('cap',50);},{name:'two'});
 h.flush();
 converged(view,model);
 assert.deepEqual(seen,['command','command','command']);
 assert.equal(view.seq,3);
 assert.equal(host.seq,3);
 // Undo and redo travel as states: a follower keeps no history and can never undo.
 model.undo();h.flush();
 assert.deepEqual(seen.at(-1),'state');
 converged(view,model);
 model.redo();h.flush();
 converged(view,model);
 assert.equal(view.state.snapshot.rules.length,model.rules.length);
 assert.equal(view.stats.diverged,0);
});

test('a layout host with gestures, rules and an object change keeps its follower exact',()=>{
 const {h,view,model}=pair(layout());
 model.add(alignLeft([model.object('a'),model.object('b')]));
 const g=model.beginEdit('a');for(let x=50;x<=90;x+=10)g.update({x});g.commit();
 h.flush();
 converged(view,model);
 model.addObject('c',{x:20,y:300,width:50,height:50});    // not a command: the state travels
 h.flush();
 converged(view,model);
 assert.equal(view.values.c.x,20);
 model.edit('c',{x:60});h.flush();
 converged(view,model);
});

test('a late follower gets the current state in one message, whatever happened before',()=>{
 const h=hub(),a=h.make('host');
 const model=scalars();
 const host=hostSync(model,{transport:a.transport,id:'H'});
 model.edit('duration',22);model.add(atMost(model.refs.duration,30));model.edit('duration',40);model.undo();
 h.flush();
 const late=joinSync({transport:h.make('late').transport,id:'L'});
 h.flush();
 converged(late,model);
 assert.equal(late.stats.applied,1);
 assert.deepEqual(host.peers,['L']);
});

test('a follower that starts before its host joins when the host announces',()=>{
 const h=hub(),b=h.make('view');
 const view=joinSync({transport:b.transport,id:'V'});
 h.flush();
 assert.equal(view.joined,false);
 const model=scalars();
 hostSync(model,{transport:h.make('host').transport,id:'H'});
 h.flush();
 assert.equal(view.joined,true);
 converged(view,model);
});

test('duplicate, stale and reordered changes are absorbed; a gap is repaired by a resync',()=>{
 const problems=[];
 const {h,view,model}=pair(scalars(),{view:{onProblem:p=>problems.push(p)}});
 model.edit('duration',11);
 h.duplicate(0);                          // the same change twice
 h.flush();
 converged(view,model);
 assert.equal(view.stats.duplicates,1,JSON.stringify(problems));
 // Reordered: seq 3 arrives before seq 2.
 model.edit('duration',12);model.edit('duration',13);
 h.reorder();h.flush();
 converged(view,model);
 assert.equal(view.seq,3);
 // A lost change: seq 5 arrives, 4 never does. The follower asks again and is repaired.
 model.edit('duration',14);
 const lost=h.drop(0);
 assert.equal(lost.message.seq,4);
 model.edit('duration',15);
 for(let n=0;n<10;n++)model.edit('start',n);          // enough held changes to pass the window
 h.flush();
 converged(view,model);
 assert.ok(view.stats.resyncs>=1);
 assert.ok(problems.some(p=>p.kind==='gap'));
});

test('stale epochs, malformed and foreign messages are dropped and counted, never applied',()=>{
 const h=hub(),a=h.make('host'),b=h.make('view'),intruder=h.make('x');
 const model=scalars();
 hostSync(model,{transport:a.transport,id:'H'});
 const problems=[];
 const view=joinSync({transport:b.transport,id:'V',onProblem:p=>problems.push(p.kind)});
 h.flush();
 const base={ns:'constrain-sync',v:1,host:'H',epoch:view.epoch,type:'change'};
 const inject=message=>{for(const l of [...b.listeners])l(message);};
 const state=structuredClone(view.state);
 for(const message of [
  null,5,'x',[],{},{ns:'other'},{ns:'constrain-sync'},{ns:'constrain-sync',v:'1',type:'change'},{ns:'constrain-sync',v:1,type:'nope'},
  {...base,seq:'2'},{...base,seq:-1},{...base,seq:1.5},{...base,host:'../../x',seq:2},
  {...base,epoch:'old',seq:2,kind:'state',state},
  {...base,seq:1,kind:'command',entry:{kind:'command',command:{type:'edit',target:'duration',value:99}},digest:'00000000'},   // wrong digest
  {...base,seq:view.seq+1,kind:'command',entry:null},
  {...base,seq:view.seq+1,kind:'sparkle'},
  {ns:'constrain-sync',v:1,type:'welcome',host:'H',to:'V',epoch:'e',seq:0,state:{...state,version:9}},
  {ns:'constrain-sync',v:99,type:'change'},
  Object.assign(Object.create({inherited:1}),{ns:'constrain-sync'})
 ])inject(message);
 inject(new Proxy({},{get(){throw new Error('hostile');},ownKeys(){throw new Error('hostile');}}));
 assert.equal(view.values.duration,10);
 assert.ok(view.stats.malformed>=8,JSON.stringify(view.stats));
 assert.ok(problems.includes('stale')&&problems.includes('version'));
 // A real change still applies afterwards.
 model.edit('duration',31);h.flush();
 converged(view,model);
 void intruder;
});

test('the follower is read-only: a second host is a reported conflict, followers ignore each other, and nothing a peer sends can write to the host',()=>{
 const h=hub(),a=h.make('host');
 const model=scalars();
 const problems=[];
 const host=hostSync(model,{transport:a.transport,id:'H',onProblem:p=>problems.push(p)});
 const v1=joinSync({transport:h.make('v1').transport,id:'V1'}),v2=joinSync({transport:h.make('v2').transport,id:'V2'});
 h.flush();
 assert.deepEqual(host.peers.sort(),['V1','V2']);
 // A rival host on the same channel: neither accepts the other, and the follower stays with the first.
 const other=scalars();other.edit('duration',77);
 const rival=hostSync(other,{transport:h.make('rival').transport,id:'R',onProblem:p=>problems.push(p)});
 h.flush();
 assert.ok(problems.some(p=>p.kind==='host-conflict'));
 assert.equal(v1.host,'H');
 converged(v1,model);
 other.edit('duration',78);h.flush();
 converged(v1,model);
 converged(v2,model);
 // Followers have no write API at all.
 for(const key of ['edit','add','undo','redo','transaction','dispatch','send'])assert.equal(v1[key],undefined,key);
 // Messages that would write if the host trusted its peers are inert.
 const inject=message=>{for(const l of [...a.listeners])l(message);};
 inject({ns:'constrain-sync',v:1,type:'change',host:'EVIL',epoch:'x',seq:1,kind:'command',entry:{kind:'command',command:{type:'edit',target:'duration',value:1e5}}});
 inject({ns:'constrain-sync',v:1,type:'command',peer:'V1',command:{type:'edit',target:'duration',value:1e5}});
 assert.equal(model.values.duration,10);
 void rival;
});

test('an echo is not a loop: a message that carries this peer\'s own id is ignored and a host never answers a host',()=>{
 const h=hub(),a=h.make('host');
 const model=scalars();
 const host=hostSync(model,{transport:a.transport,id:'H'});
 const sent=a.sent;
 for(const l of [...a.listeners]){
  l({ns:'constrain-sync',v:1,type:'hello',peer:'H'});            // our own hello looped back
  l({ns:'constrain-sync',v:1,type:'announce',host:'H',epoch:'x',seq:0});
 }
 assert.equal(a.sent,sent);
 assert.equal(host.peers.length,0);
 // Two followers on a channel that echoes everything to everyone settle: no message storm.
 const v1=joinSync({transport:h.make('v1').transport,id:'V1'}),v2=joinSync({transport:h.make('v2').transport,id:'V2'});
 h.flush();
 const total=h.queue.length;
 model.edit('duration',12);h.flush();
 assert.equal(h.queue.length,total);
 converged(v1,model);converged(v2,model);
});

test('disconnect and reconnect: a heartbeat shows a follower it missed changes and a resync repairs it',()=>{
 const problems=[];
 const {h,a,b,view,model,host}=pair(scalars(),{view:{onProblem:p=>problems.push(p.kind)}});
 b.online=false;                           // the follower's channel drops
 model.edit('duration',11);model.edit('duration',12);
 h.flush();
 assert.notEqual(view.values.duration,12);
 b.online=true;
 host.heartbeat();h.flush();               // the heartbeat shows the gap, the resync repairs it
 converged(view,model);
 assert.ok(problems.includes('gap'));
 // The host's send side drops: failures are counted and reported, the model keeps working, and the next announce repairs it.
 const issues=[];
 const h2=hub(),a2=h2.make('host'),b2=h2.make('view');
 const m2=scalars();
 const host2=hostSync(m2,{transport:a2.transport,id:'H2',onProblem:p=>issues.push(p.kind)});
 const view2=joinSync({transport:b2.transport,id:'V2'});
 h2.flush();
 a2.online=false;
 assert.equal(m2.edit('duration',14).ok,true);
 assert.deepEqual(issues,['send-failed']);
 assert.equal(host2.stats.sendFailures,1);
 a2.online=true;
 host2.heartbeat();h2.flush();
 converged(view2,m2);
 void a;
});

test('a follower can rejoin after the host restarts with a new epoch',()=>{
 const h=hub(),a=h.make('host'),b=h.make('view');
 const model=scalars();
 const host=hostSync(model,{transport:a.transport,id:'H'});
 const view=joinSync({transport:b.transport,id:'V'});
 h.flush();
 const first=view.epoch;
 model.edit('duration',12);h.flush();
 host.pause();
 model.edit('duration',14);model.edit('duration',15);        // not sent
 h.flush();
 assert.equal(view.values.duration,12);
 host.resume();h.flush();                                       // new epoch, announce, rejoin
 assert.notEqual(view.epoch,first);
 converged(view,model);
 model.edit('duration',16);h.flush();
 converged(view,model);
 host.close();h.flush();
 assert.equal(view.live,false);
 assert.equal(view.joined,true);                                // the last state stays readable
});

test('pause and resume on a follower: changes are not applied while paused and resume resyncs',()=>{
 const {h,view,model}=pair();
 view.pause();view.pause();
 model.edit('duration',12);h.flush();
 assert.notEqual(view.values.duration,12);
 view.resume();view.resume();h.flush();
 converged(view,model);
 assert.equal(view.paused,false);
});

test('teardown is idempotent, removes only its own listener and leaves the caller\'s transport usable',()=>{
 const h=hub(),a=h.make('host'),b=h.make('view'),bystander=h.make('bystander');
 const heard=[];
 bystander.listeners.add(m=>heard.push(m.type));
 const model=scalars();
 const host=hostSync(model,{transport:a.transport,id:'H'});
 const view=joinSync({transport:b.transport,id:'V'});
 h.flush();
 assert.equal(a.listeners.size,1);assert.equal(b.listeners.size,1);
 view.close();view.close();view[Symbol.dispose]();
 assert.equal(b.listeners.size,0);
 assert.equal(view.closed,true);
 assert.equal(view.subscribe(()=>{})(),undefined);
 assert.equal(view.resync(),false);
 view.pause();view.resume();
 host.close();host.close();
 assert.equal(a.listeners.size,0);
 h.flush();
 assert.equal(heard.at(-1),'bye');
 // The channels themselves still work: the caller can send on them and subscribe again.
 a.transport.send({custom:true});
 h.flush();
 assert.equal(heard.at(-1),undefined);
 const seen=[];
 const off=b.transport.subscribe(m=>seen.push(m.custom));
 a.transport.send({custom:'again'});h.flush();
 assert.deepEqual(seen,['again']);off();
 // After close the host stops observing the model.
 const sent=a.sent;
 model.edit('duration',99);
 assert.equal(a.sent,sent);
 host.heartbeat();host.announce();host.pause();host.resume();
 assert.equal(a.sent,sent);
 // A follower closed by `using` releases too.
 {using scoped=joinSync({transport:b.transport,id:'W'});void scoped;assert.equal(b.listeners.size,1);}
 assert.equal(b.listeners.size,0);
});

test('options and transports are validated',()=>{
 const model=scalars();
 assert.throws(()=>hostSync(model),TypeError);
 assert.throws(()=>hostSync(model,{transport:{}}),TypeError);
 assert.throws(()=>hostSync({},{transport:hub().make('x').transport}),TypeError);
 assert.throws(()=>hostSync(model,{transport:hub().make('x').transport,id:'bad id'}),TypeError);
 assert.throws(()=>hostSync(model,{transport:hub().make('x').transport,extra:1}),TypeError);
 assert.throws(()=>joinSync(),TypeError);
 assert.throws(()=>joinSync({transport:hub().make('x').transport,window:-1}),TypeError);
 assert.throws(()=>fromPort({}),TypeError);
 assert.throws(()=>fromPort(new MessageChannel().port1,{accept:1}),TypeError);
});

// ---- real channels ---------------------------------------------------------------------------------------------------
const until=async(condition,label)=>{
 const stop=Date.now()+4000;
 while(!condition()){if(Date.now()>stop)assert.fail('timed out waiting for '+label);await new Promise(resolve=>setTimeout(resolve,5));}
};

test('over a real MessageChannel: join, incremental changes, undo, heartbeat and teardown that leaves the ports open',async()=>{
 const {port1,port2}=new MessageChannel();
 const model=layout();
 const host=hostSync(model,{transport:fromPort(port1),id:'H'});
 const view=joinSync({transport:fromPort(port2),id:'V'});
 await until(()=>view.joined,'join');
 converged(view,model);
 model.add(alignLeft([model.object('a'),model.object('b')]));
 model.edit('a',{x:90});
 await until(()=>view.seq===2,'two changes');
 converged(view,model);
 model.undo();
 await until(()=>view.seq===3,'undo');
 converged(view,model);
 host.heartbeat();
 await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(view.stats.resyncs,0);
 // Teardown removes the listeners it added.
 assert.equal(getEventListeners(port1,'message').length,1);
 assert.equal(getEventListeners(port2,'message').length,1);
 view.close();host.close();host.close();
 assert.equal(getEventListeners(port1,'message').length,0);
 assert.equal(getEventListeners(port2,'message').length,0);
 // The ports are the caller's: still open and usable.
 const got=[];
 port2.addEventListener('message',e=>got.push(e.data));
 port2.start();
 port1.postMessage('still open');
 await until(()=>got.includes('still open'),'caller message');
 port1.close();port2.close();
});

test('over a real BroadcastChannel: two followers and a late joiner converge on one host',async()=>{
 const name='constrain-sync-test-'+Math.random().toString(36).slice(2);
 const channels=[];
 const open=()=>{const c=new BroadcastChannel(name);channels.push(c);return c;};
 const model=scalars();
 const host=hostSync(model,{transport:fromPort(open()),id:'H'});
 const v1=joinSync({transport:fromPort(open()),id:'V1'}),v2=joinSync({transport:fromPort(open()),id:'V2'});
 await until(()=>v1.joined&&v2.joined,'both join');
 model.edit('duration',21);model.add(atMost(model.refs.duration,30));model.edit('duration',40);
 await until(()=>v1.seq===3&&v2.seq===3,'changes');
 converged(v1,model);converged(v2,model);
 const late=joinSync({transport:fromPort(open()),id:'V3'});
 await until(()=>late.joined,'late join');
 converged(late,model);
 assert.equal(late.seq,3);
 assert.deepEqual(host.peers.sort(),['V1','V2','V3']);
 late.close();v1.close();v2.close();host.close();
 await new Promise(resolve=>setTimeout(resolve,20));
 for(const c of channels)assert.equal(getEventListeners(c,'message').length,0);
 for(const c of channels)c.close();
});

test('the accept filter of fromPort drops events the caller does not trust',async()=>{
 const {port1,port2}=new MessageChannel();
 const model=scalars();
 const rejected=[];
 const host=hostSync(model,{transport:fromPort(port1),id:'H'});
 const view=joinSync({transport:fromPort(port2,{accept:event=>{rejected.push(event.data.type);return false;}}),id:'V'});
 await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(view.joined,false);
 assert.ok(rejected.length>0);
 view.close();host.close();port1.close();port2.close();
});

test('a random session on a host with two followers ends in agreement, through loss and duplication',()=>{
 for(const seed of [1,2,3,4]){
  let s=seed;const rand=()=>{s=(s*1664525+1013904223)%4294967296;return s/4294967296;};
  const model=scalars();
  const h=hub();
  const host=hostSync(model,{transport:h.make('host').transport,id:'H'});
  const views=[joinSync({transport:h.make('v1').transport,id:'V1'}),joinSync({transport:h.make('v2').transport,id:'V2'})];
  h.flush();
  const targets=['start','end','duration','cap'];
  for(let step=0;step<80;step++){
   const roll=rand();
   if(roll<.5)model.edit(targets[Math.floor(rand()*4)],Math.round(rand()*100));
   else if(roll<.6)model.undo();
   else if(roll<.65)model.redo();
   else if(roll<.75)model.add(atMost(model.refs[targets[Math.floor(rand()*4)]],200));
   else if(roll<.8)model.transaction(t=>{t.edit('start',Math.round(rand()*50));t.edit('end',60+Math.round(rand()*50));});
   if(rand()<.2&&h.queue.length)h.drop(Math.floor(rand()*h.queue.length));
   if(rand()<.1&&h.queue.length)h.duplicate(Math.floor(rand()*h.queue.length));
   if(rand()<.1)h.reorder();
   if(rand()<.3)h.flush();
  }
  h.flush();host.heartbeat();h.flush();host.heartbeat();h.flush();
  for(const view of views)converged(view,model);
 }
});
