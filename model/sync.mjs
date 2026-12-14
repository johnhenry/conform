// Optional synchronization of one authoritative model with detached read-only replicas over an injectable transport.
// One host writes and owns undo; any number of followers read. The transport is anything with send and subscribe.
import {createState,reduce,readValues} from './core.mjs';
import {OBSERVE,OPEN} from './internal.mjs';
import {copyData} from './snapshots.mjs';
import {entryFromEvent} from './entries.mjs';
import {originOf} from './replay.mjs';

const NAMESPACE='constrain-sync',PROTOCOL=1;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const randomId=()=>globalThis.crypto?.randomUUID?.().slice(0,12)??Math.random().toString(36).slice(2,14);
const ID=/^[A-Za-z0-9._:-]{1,64}$/;
const TYPES=['hello','announce','welcome','change','head','resync','bye','version-mismatch'];
const MAX_SEQ=1e15;
const MAX_PEERS=1024,BURST=16;

// What an incoming message says before it is copied. Only own data properties are read (never a getter), so a message addressed to someone else costs nothing.
const peek=(raw,key)=>{
 if(raw===null||typeof raw!=='object')return undefined;
 try{const descriptor=Object.getOwnPropertyDescriptor(raw,key);return descriptor&&'value' in descriptor?descriptor.value:undefined;}catch{return undefined;}
};
// A message for another peer, or for nobody here, is dropped before any copy is made.
const addressedElsewhere=(raw,id)=>{const to=peek(raw,'to');return typeof to==='string'&&to!==id;};
// A newer protocol version cannot be read, but its sender is told once that this side speaks version PROTOCOL.
const NEWER_ASKS={hello:'peer',resync:'peer',announce:'host',welcome:'host'};

// A change is checked by comparing digests of the snapshot a peer reached: values to 1e-6 (solver noise is far below it), rules by ID and shape.
const normalize=value=>{
 if(typeof value==='number')return value===0?0:Math.round(value*1e6)/1e6;
 if(Array.isArray(value))return value.map(normalize);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,normalize(item)]));
 return value;
};
const digestOf=snapshot=>{
 const text=JSON.stringify(normalize(snapshot));
 let hash=0x811c9dc5;
 for(let i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,0x01000193)>>>0;}
 return hash.toString(16).padStart(8,'0');
};

/** A transport over a MessagePort, a BroadcastChannel, a Worker or anything with `postMessage` and `addEventListener('message')`.
 * `accept(event)` filters incoming events (check `event.origin` or `event.source` there). The port is never closed by this adapter:
 * unsubscribing removes only the listener it added. */
export const fromPort=(port,options)=>{
 if(!port||typeof port.postMessage!=='function'||typeof port.addEventListener!=='function'||typeof port.removeEventListener!=='function')throw new TypeError('Provide an object with postMessage, addEventListener and removeEventListener');
 if(options!==undefined&&(!plain(options)||Object.keys(options).some(key=>!['accept','start'].includes(key))))throw new TypeError('Expected options with only accept, start');
 const {accept,start=true}=options??{};
 if(accept!==undefined&&typeof accept!=='function')throw new TypeError('accept must be a function');
 return {
  send:message=>port.postMessage(message),
  subscribe:listener=>{
   const handler=event=>{try{if(accept&&!accept(event))return;}catch{return;}listener(event.data);};
   port.addEventListener('message',handler);
   // addEventListener alone does not start a MessagePort that was not already started.
   if(start&&typeof port.start==='function')port.start();
   return ()=>port.removeEventListener('message',handler);
  }
 };
};

const transportOf=transport=>{
 if(!transport||typeof transport.send!=='function'||typeof transport.subscribe!=='function')throw new TypeError('transport needs send(message) and subscribe(listener) that returns an unsubscribe function');
 return transport;
};

const settings=(options,allowed)=>{
 if(!plain(options)||Object.keys(options).some(key=>!allowed.includes(key)))throw new TypeError('Expected options with only '+allowed.join(', '));
 const {id=randomId(),onProblem,solver}=options;
 if(typeof id!=='string'||!ID.test(id))throw new TypeError('id must be a short string of letters, digits and . _ : -');
 if(onProblem!==undefined&&typeof onProblem!=='function')throw new TypeError('onProblem must be a function');
 return {id,onProblem,solver};
};

// The envelope of every incoming message. Anything else is dropped before it is looked at.
const envelope=raw=>{
 const copied=copyData(raw,'message');
 if(!copied.ok)return {problem:'malformed',message:copied.message};
 const data=copied.value;
 if(!plain(data)||data.ns!==NAMESPACE)return {problem:'foreign'};
 if(!Number.isInteger(data.v)||data.v<1)return {problem:'malformed',message:'Expected a positive integer protocol version'};
 if(data.v>PROTOCOL)return {problem:'version',message:`Protocol version ${data.v} is newer than this library's ${PROTOCOL}`};
 if(!TYPES.includes(data.type))return {problem:'malformed',message:'Unknown message type'};
 return {data};
};
const goodId=value=>typeof value==='string'&&ID.test(value);
const goodNumber=value=>Number.isInteger(value)&&value>=0&&value<=MAX_SEQ;

/** Make a model the authoritative writer: followers receive its state at join and every committed change after. The host is the only writer and owns undo.
 * Pass `transport` (send and subscribe). Call `heartbeat()` on your own schedule so followers notice a lost change; nothing here uses a timer.
 * @example const host=hostSync(layout,{transport:fromPort(new BroadcastChannel('doc'))});
 */
export const hostSync=(model,options)=>{
 const {id,onProblem,solver}=settings(options??{},['transport','id','onProblem','solver','maxPeers','welcomeInterval','now']);
 const transport=transportOf(options?.transport);
 const {maxPeers=64,welcomeInterval=100,now=Date.now}=options;
 if(!Number.isInteger(maxPeers)||maxPeers<1||maxPeers>MAX_PEERS)throw new TypeError(`maxPeers must be an integer from 1 to ${MAX_PEERS}`);
 if(typeof welcomeInterval!=='number'||!(welcomeInterval>=0)||!Number.isFinite(welcomeInterval)||typeof now!=='function')throw new TypeError('welcomeInterval must be a nonnegative number of milliseconds and now a function');
 const observe=model?.[OBSERVE];
 if(typeof observe!=='function')throw new TypeError('Provide a model from createLayout, createModel or createPalette');
 const stats={sent:0,received:0,ignored:0,malformed:0,sendFailures:0,joins:0};
 const peers=new Map();            // peer id -> the nonce of its last question, when its burst window began and how many welcomes it got in it
 const told=new Set();             // senders of a newer protocol version that were already answered
 let epoch=randomId(),seq=0,closed=false,paused=false;
 const problem=(kind,message,extra)=>{stats[kind==='malformed'?'malformed':kind==='send-failed'?'sendFailures':'ignored']++;try{onProblem?.({kind,message,...extra});}catch{/* a reporting hook never breaks the host */}};
 const post=message=>{
  try{transport.send({ns:NAMESPACE,v:PROTOCOL,host:id,...message});stats.sent++;return true;}
  catch(error){problem('send-failed',String(error?.message??error));return false;}
 };
 const stateOf=()=>{
  const made=createState(model.snapshot,{solver});
  if(!made.ok)throw new TypeError(made.message);
  return made.state;
 };
 // Fail now, not on the first change: a model or solver this host cannot read as a state is a mistake in the call, not a runtime event.
 stateOf();
 const welcome=(to,nonce)=>{post({type:'welcome',to,nonce,epoch,seq,state:stateOf()});stats.joins++;};
 let dirty=model[OPEN]>0;          // a gesture was open when this host started: its commit is not announced as a change, so the state goes out when it ends
 const announce=()=>{if(!closed&&!paused)post({type:'announce',epoch,seq,versions:[PROTOCOL]});};
 const change=body=>{seq++;post({type:'change',epoch,seq,digest:digestOf(model.snapshot),...body});};
 const stop=observe(event=>{
  if(closed||paused)return;
  if(event.type==='idle'){if(dirty&&model[OPEN]===0){dirty=false;change({kind:'state',state:stateOf()});}return;}
  const made=entryFromEvent(event,{solver,now:()=>model.snapshot});
  if(made.skip||made.attempt)return;
  const {entry,boundary}=made;
  // Commands travel as commands. Undo, redo and anything a command cannot express travel as the resulting state: a follower keeps no history.
  if(entry&&entry.kind==='command'&&event.outcome!=='unchanged'){change({kind:'command',entry});return;}
  if(entry&&entry.kind==='command')return;
  if(entry||boundary)change({kind:'state',state:stateOf()});
 });
 const receive=raw=>{
  if(closed||paused)return;
  stats.received++;
  if(addressedElsewhere(raw,id))return;
  if(peek(raw,'ns')===NAMESPACE&&Number.isInteger(peek(raw,'v'))&&peek(raw,'v')>PROTOCOL){
   const who=peek(raw,NEWER_ASKS[peek(raw,'type')]);
   problem('version',`Protocol version ${peek(raw,'v')} is newer than this library's ${PROTOCOL}`);
   if(typeof who==='string'&&ID.test(who)&&!told.has(who)&&told.size<MAX_PEERS){told.add(who);post({type:'version-mismatch',to:who,supported:[PROTOCOL]});}
   return;
  }
  const read=envelope(raw);
  if(read.problem){if(read.problem!=='foreign')problem(read.problem,read.message);return;}
  const {data}=read;
  // A message from this host, or one that is not addressed to anyone it can answer, is ignored: no echo, no loop.
  if(data.host===id||data.peer===id)return;
  switch(data.type){
   case 'hello':case 'resync':{
    if(!goodId(data.peer)||!goodId(data.nonce)){problem('malformed','A join needs a peer id and a nonce');return;}
    const known=peers.get(data.peer),at=now();
    if(!known&&peers.size>=maxPeers){problem('peer-limit',`This host already has ${maxPeers} peers; ${data.peer} was not welcomed`,{peer:data.peer});return;}
    // The same question twice is one question. A peer may ask afresh a few times in a burst (a retry after a lost answer), not without end.
    if(known&&known.nonce===data.nonce){problem('coalesced','This join was answered already',{peer:data.peer});return;}
    const fresh=!known||at-known.at>=welcomeInterval;
    if(!fresh&&known.count>=BURST){problem('rate-limited',`${data.peer} is asking too often`,{peer:data.peer});return;}
    peers.set(data.peer,{nonce:data.nonce,at:fresh?at:known.at,count:fresh?1:known.count+1});welcome(data.peer,data.nonce);return;
   }
   case 'bye':if(goodId(data.peer))peers.delete(data.peer);return;
   case 'version-mismatch':problem('version-mismatch','A peer does not speak this protocol version',{supported:data.supported});return;
   case 'announce':case 'welcome':case 'change':case 'head':
    if(goodId(data.host))problem('host-conflict',`Another host (${data.host}) is on this channel; this host stays the only writer here`,{host:data.host});
    return;
   default:return;
  }
 };
 const unsubscribe=transport.subscribe(receive);
 announce();
 const close=()=>{
  if(closed)return;
  closed=true;stop();unsubscribe();
  try{transport.send({ns:NAMESPACE,v:PROTOCOL,type:'bye',peer:id,host:id});}catch{/* the channel may already be gone */}
 };
 return Object.freeze({
  id,
  get epoch(){return epoch;},get seq(){return seq;},get closed(){return closed;},get paused(){return paused;},get peers(){return [...peers.keys()];},get stats(){return {...stats};},
  /** Tell followers the current sequence so one that missed a change asks for a resync. */
  heartbeat:()=>{if(!closed&&!paused)post({type:'head',epoch,seq,digest:digestOf(model.snapshot)});},
  /** Say that this host exists, for followers that started first or reconnected. */
  announce,
  /** Stop sending. Changes made meanwhile are not queued: resume starts a new epoch and followers rejoin from the state as it is then. */
  pause:()=>{if(!closed)paused=true;},
  resume:()=>{if(closed||!paused)return;paused=false;epoch=randomId();seq=0;announce();},
  close,
  [Symbol.dispose]:close
 });
};

/** Follow a host: receive its state at join and keep it current. A follower is read-only and holds a State, not a model.
 * It follows one host at a time. When that host says `bye`, or `resync()` finds it not live, the follower adopts the next host that welcomes it
 * (a fresh epoch and its full state); `retarget(hostId?)` moves it on purpose. Call `resync()` after a reconnect. Nothing here uses a timer.
 * Trust: a host or follower believes any peer on its channel. The ids are names, not credentials; see docs/sync.md.
 * @example const view=joinSync({transport:fromPort(channel)});view.subscribe(state=>draw(readValues(state)));
 */
export const joinSync=options=>{
 const {id,onProblem,solver}=settings(options,['transport','id','onProblem','solver','window']);
 const transport=transportOf(options?.transport);
 const windowSize=options.window??8;
 if(!Number.isInteger(windowSize)||windowSize<0||windowSize>256)throw new TypeError('window must be an integer from 0 to 256');
 const stats={received:0,applied:0,duplicates:0,stale:0,malformed:0,ignored:0,resyncs:0,diverged:0,sendFailures:0};
 const listeners=new Set();
 // `host` is the host being followed (kept after it closes, so the follower can say what it lost); `live` says it is still there. `pinned` is a host
 // chosen with retarget(id): only that one is followed. `nonce` is the question this follower is waiting on: only a welcome that answers it is believed.
 let host,epoch,seq=0,state,closed=false,paused=false,live=false,needState=true,buffer=new Map(),pinned,nonce,toldVersion=false;
 const problem=(kind,message,extra)=>{
  const key={malformed:'malformed',duplicate:'duplicates',stale:'stale','send-failed':'sendFailures',diverged:'diverged'}[kind]??'ignored';
  stats[key]++;
  try{onProblem?.({kind,message,...extra});}catch{/* a reporting hook never breaks the follower */}
 };
 const post=message=>{
  try{transport.send({ns:NAMESPACE,v:PROTOCOL,peer:id,...message});return true;}
  catch(error){problem('send-failed',String(error?.message??error));return false;}
 };
 // A directed question goes to one host; a broadcast goes to whichever host answers first.
 const ask=(type,to,extra)=>{nonce=randomId();return post({type,nonce,...(to?{to}:{}),...extra});};
 const hello=to=>ask('hello',to,{versions:[PROTOCOL]});
 const resync=()=>{
  buffer=new Map();needState=true;stats.resyncs++;
  // A host that is no longer live cannot answer: ask any host, not the one that left.
  if(live&&host)return ask('resync',host,{...(epoch?{epoch,have:seq}:{})});
  return ask('resync',pinned);
 };
 const emit=change=>{for(const listener of [...listeners]){try{listener(state,change);}catch(error){problem('listener',String(error?.message??error));}}};
 const adopt=(next,at,fromEpoch,kind)=>{state=next;seq=at;epoch=fromEpoch;buffer=new Map();needState=false;live=true;nonce=undefined;stats.applied++;emit({kind,seq});};
 const apply=data=>{
  // Returns false when the follower must ask for the state again. Nothing is kept unless the whole change checks out.
  let next;
  if(data.kind==='state'){
   const made=originOf(data.state,solver,'message.state');
   if(!made.ok){problem('malformed',made.message,{path:made.detail?.path});return false;}
   next=made.state;
  }else if(data.kind==='command'){
   if(!plain(data.entry)||data.entry.kind!=='command'||!plain(data.entry.command)){problem('malformed','Expected a command entry');return false;}
   const result=reduce(state,data.entry.command,{solver});
   if(!result.ok){problem('diverged',`The follower could not apply a change the host made: ${result.message}`,{reason:result.reason});return false;}
   next=result.state;
  }else{problem('malformed','Unknown change kind');return false;}
  if(typeof data.digest==='string'&&data.digest!==digestOf(next.snapshot)){problem('diverged','The state after the change differs from the host\'s');return false;}
  state=next;seq=data.seq;stats.applied++;emit({kind:data.kind,seq});
  return true;
 };
 const drain=()=>{
  while(buffer.has(seq+1)){
   const next=buffer.get(seq+1);buffer.delete(seq+1);
   if(!apply(next)){resync();return;}
  }
 };
 // Following another host is allowed only when no host is live, or the follower was told to move.
 const following=other=>live&&host&&host!==other;
 const receive=raw=>{
  if(closed||paused)return;
  stats.received++;
  if(addressedElsewhere(raw,id))return;
  if(peek(raw,'ns')===NAMESPACE&&Number.isInteger(peek(raw,'v'))&&peek(raw,'v')>PROTOCOL){
   problem('version',`Protocol version ${peek(raw,'v')} is newer than this library's ${PROTOCOL}`);
   const who=peek(raw,NEWER_ASKS[peek(raw,'type')]);
   if(!toldVersion&&typeof who==='string'&&ID.test(who)&&peek(raw,'type')!=='hello'&&peek(raw,'type')!=='resync'){toldVersion=true;post({type:'version-mismatch',to:who,supported:[PROTOCOL]});}
   return;
  }
  const read=envelope(raw);
  if(read.problem){if(read.problem!=='foreign')problem(read.problem,read.message);return;}
  const {data}=read;
  if(data.peer===id)return;                                                  // our own echo
  if(data.type==='bye'){if(data.peer===host&&live){live=false;emit({kind:'host-closed',seq});}return;}
  if(data.type==='hello'||data.type==='resync')return;                      // another follower talking: followers never answer one another
  if(!goodId(data.host)){problem('malformed','A host message needs a host id');return;}
  if(data.type==='version-mismatch'){problem('version-mismatch','The host does not speak this protocol version',{host:data.host,supported:data.supported});return;}
  switch(data.type){
   case 'announce':
    // A new or restarted host: join it, unless a live host is being followed or the follower was pinned to another.
    if(pinned&&pinned!==data.host)return;
    if(following(data.host)){problem('host-conflict',`Ignoring host ${data.host}: this follower follows ${host}`,{host:data.host});return;}
    if(!host||!live||data.epoch!==epoch)hello(data.host);
    return;
   case 'welcome':{
    if(data.to!==id)return;
    // Only an answer to the question this follower asked is believed. A welcome nobody asked for is a forgery or a stray.
    if(nonce===undefined||data.nonce!==nonce){problem('unsolicited','A welcome that answers no question of this follower',{host:data.host});return;}
    if(pinned&&pinned!==data.host){problem('host-conflict',`Ignoring host ${data.host}: this follower is pinned to ${pinned}`,{host:data.host});return;}
    if(following(data.host)){problem('host-conflict',`Ignoring host ${data.host}: this follower follows ${host}`,{host:data.host});return;}
    if(!goodId(data.epoch)||!goodNumber(data.seq)){problem('malformed','A welcome needs an epoch and a sequence');return;}
    const made=originOf(data.state,solver,'message.state');
    if(!made.ok){problem('malformed',made.message,{path:made.detail?.path});return;}
    // An answer older than what we hold must not move us back.
    if(live&&host===data.host&&epoch===data.epoch&&data.seq<seq){problem('stale','An older state than the follower holds',{seq:data.seq});return;}
    host=data.host;
    adopt(made.state,data.seq,data.epoch,'join');
    return;
   }
   case 'change':{
    if(data.host!==host){if(host)problem('host-conflict',`Ignoring changes from ${data.host}`,{host:data.host});return;}
    if(data.epoch!==epoch){problem('stale','A change from an earlier or unknown epoch',{epoch:data.epoch});return;}
    if(!goodNumber(data.seq)||data.seq<1){problem('malformed','A change needs a sequence');return;}
    if(data.seq<=seq){problem('duplicate','Already applied',{seq:data.seq});return;}
    if(data.seq>seq+1){
     // Hold it for the missing ones; too many held, or too far ahead, and the state is asked for again instead.
     if(buffer.has(data.seq)){problem('duplicate','Already held',{seq:data.seq});return;}
     buffer.set(data.seq,data);
     if(buffer.size>windowSize||data.seq>seq+windowSize+1){problem('gap','Changes are missing');resync();}
     return;
    }
    if(!apply(data)){resync();return;}
    drain();
    return;
   }
   case 'head':{
    if(data.host!==host||data.epoch!==epoch)return;
    if(!goodNumber(data.seq)){problem('malformed','A head needs a sequence');return;}
    if(data.seq>seq&&!buffer.has(seq+1)){problem('gap','The host is ahead of this follower');resync();}
    else if(data.seq===seq&&typeof data.digest==='string'&&data.digest!==digestOf(state.snapshot)){problem('diverged','The state differs from the host\'s');resync();}
    return;
   }
   default:return;
  }
 };
 const unsubscribe=transport.subscribe(receive);
 hello();
 const close=()=>{
  if(closed)return;
  closed=true;unsubscribe();listeners.clear();buffer=new Map();
  try{transport.send({ns:NAMESPACE,v:PROTOCOL,type:'bye',peer:id});}catch{/* the channel may already be gone */}
 };
 return Object.freeze({
  id,
  get joined(){return state!==undefined;},get live(){return live;},get host(){return host;},get epoch(){return epoch;},get seq(){return seq;},
  get state(){return state;},get closed(){return closed;},get paused(){return paused;},get stats(){return {...stats,held:buffer.size};},
  get values(){return state?readValues(state):undefined;},
  /** Call a listener with `(state, { kind, seq })` after every join and change. Returns an unsubscribe function. */
  subscribe:listener=>{
   if(typeof listener!=='function')throw new TypeError('Provide a listener');
   if(closed)return ()=>{};
   listeners.add(listener);return ()=>{listeners.delete(listener);};
  },
  /** Ask the host for its state again. Use it after a reconnect or whenever the follower may have missed something.
   * When the host is not live the question goes to any host, and the next one that welcomes this follower is adopted. */
  resync:()=>closed?false:resync(),
  /** Move to another host on purpose. With a host id, only that host is followed; without one, the first host that welcomes this follower is adopted.
   * The state held stays readable until the new host's state arrives. */
  retarget:hostId=>{
   if(closed)return false;
   if(hostId!==undefined&&!goodId(hostId))throw new TypeError('hostId must be a short string of letters, digits and . _ : -');
   pinned=hostId;live=false;needState=true;buffer=new Map();epoch=undefined;
   return hello(hostId);
  },
  /** Stop applying messages. resume() asks the host for the state as it is then. */
  pause:()=>{if(!closed)paused=true;},
  resume:()=>{if(closed||!paused)return;paused=false;resync();},
  close,
  [Symbol.dispose]:close
 });
};
