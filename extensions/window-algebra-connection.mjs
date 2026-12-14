// The live connection between floating windows and a Window Algebra manager (constrain#4, #5, #6, #7).
//
// Links are state (one inert carrier rule each, see window-algebra-links.mjs), so every edit below is an ordinary manager
// transaction: one undo step for the link and the placements it caused, atomic, replayable, and saved with the workspace.
// The connection itself holds only what is not state: listeners, the one-gesture bypass, the stage subscription and the
// placements a reflow should return to. Disposing it releases those; the links stay with the workspace.
import {LINK_VERSION,POLICY_NAME,RULE_PREFIX,carrier,checkLink,decode,readLinks,suspensions,activeLinks,componentOf,failure,categoryOf,validLinkId} from './window-algebra-links.mjs';
import {solve,sameRect,sentence,EPSILON} from './window-algebra-solve.mjs';
const FIELDS=['x','y','width','height'];
const GEOMETRY=new Set(['window/move','window/resize']);
const ENDS=new Set(['commit','cancel','restore']);
const rectOf=p=>({x:p.x,y:p.y,width:p.width,height:p.height});
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const direction=state=>state.config?.direction==='rtl'?'rtl':'ltr';
const disposable=fn=>{let done=false;const stop=()=>{if(done)return;done=true;fn();};return Object.assign(()=>stop(),{dispose:stop,[Symbol.dispose]:stop,get closed(){return done;}});};
const partition=links=>{
 const out=[],seen=new Set();
 for(const link of links){
  if(seen.has(link.id))continue;
  const comp=componentOf(links,link.members[0]);
  comp.links.forEach(l=>seen.add(l.id));
  out.push(comp);
 }
 return out;
};
/** Turn a rejected manager result into the adapter's contract, keeping what the manager said under `wa`. */
const fromManager=(result,fallback)=>{
 const failed=result.failed;
 const reason=failed?.reason??result.reason??fallback;
 const detail=result.detail??failed?.detail;
 return {ok:false,outcome:'rejected',reason,category:result.category??failed?.category??categoryOf(reason),message:`The manager refused: ${reason}`,...(detail===undefined?{}:{detail}),source:'window-algebra',wa:result};
};
/** Build the pure helpers and the connection. `floating` carries `stage`, `policies` and its `options`. */
export const connect=(floating,wm,options={})=>{
 if(!wm||typeof wm.transaction!=='function'||typeof wm.getState!=='function')throw new TypeError('connect needs a Window Algebra manager (createWindowManager)');
 const {stage}=floating,contain=floating.options.contain!==false;
 const schedule=options.schedule??(typeof globalThis.requestAnimationFrame==='function'?task=>globalThis.requestAnimationFrame(task):task=>queueMicrotask(task));
 let closed=false;
 const releases=new Set(),listeners=new Set();
 const handles=new Map();
 const state=()=>wm.getState();
 const region=st=>{
  if(st.config?.bounds==='none'||!contain)return {ok:true,rect:null};
  return stage.read(direction(st));
 };
 const guard=()=>closed?failure('disposed','This connection was disposed; connect again'):null;

 // ---- reading
 const statusOf=(st,link)=>{
  if(!link.enabled)return {state:'disabled',reasons:[]};
  const reasons=suspensions(st,link);
  if(!reasons.length){const r=region(st);if(!r.ok)reasons.push({reason:r.reason,...(r.detail?{detail:r.detail}:{})});}
  return {state:reasons.length?'suspended':'active',reasons:Object.freeze(reasons)};
 };
 const viewOf=(st,link)=>Object.freeze({...link,members:Object.freeze(link.members.map(id=>wm.ref(id))),status:statusOf(st,link)});
 const links=()=>readLinks(state()).links.map(link=>viewOf(state(),link));
 const find=id=>readLinks(state()).links.find(link=>link.id===id);

 // ---- placements
 /** What placing the links in `among` would do: one solve per component. */
 const plan=(st,active,{only,start}={})=>{
  const moves=[];
  for(const comp of partition(active)){
   if(only&&!comp.links.some(l=>only.has(l.id)))continue;
   const where=region(st);
   if(!where.ok)return {ok:false,failure:failure('stage-unavailable',`Linked windows need a stage: ${where.reason}`,{reason:where.reason,...(where.detail?{detail:where.detail}:{})})};
   const out=solve({...comp,direction:direction(st)},st,where.rect,{start});
   if(!out.ok)return {ok:false,failure:{...out.failure,detail:{...out.failure.detail,links:comp.links.map(l=>l.id)}}};
   for(const id of comp.members){
    const from=rectOf(st.windows[id].placement),to=out.rects[id];
    if(!sameRect(from,to))moves.push({id,from,to:{...to}});
   }
  }
  return {ok:true,moves};
 };
 const place=(m,moves,{history}={})=>{
  for(const {id,to} of moves)m.dispatch({type:'window/resize',id,...to,bypass:[POLICY_NAME],...(history===false?{history:false}:{})});
 };
 const run=(name,body,{result,history}={})=>{
  const out=wm.transaction(body,{name});
  if(!out.ok)return fromManager(out,'rejected');
  return {ok:true,outcome:out.outcome,edits:out.edits??[],steps:out.steps,wa:out,...(result?result(out):{})};
 };

 // ---- members
 const resolveMembers=members=>{
  if(!Array.isArray(members))return failure('invalid-input','members is an array of window IDs or window references',{option:'members'});
  const ids=[];
  for(const target of members){
   if(typeof target==='string'){
    if(!target)return failure('invalid-input','A member is a non-empty window ID',{option:'members'});
    ids.push(target);continue;
   }
   if(!isObject(target)&&typeof target!=='function'||typeof target.id!=='string')return failure('invalid-input','A member is a window ID or a reference from wm.ref',{option:'members'});
   let ref;
   try{ref=wm.ref(target);}catch{return failure('foreign-reference','A window reference belongs to another manager',{id:target.id});}
   ids.push(ref.id);
  }
  return {ok:true,ids};
 };
 const complete=(spec,id,existing)=>{
  const resolved=resolveMembers(spec.members??existing?.members);
  if(!resolved.ok)return resolved;
  return checkLink({...(existing??{}),...spec,id,members:resolved.ids,enabled:spec.enabled??existing?.enabled??true});
 };
 const ensureWindows=(st,ids)=>{
  const missing=ids.filter(id=>!Object.hasOwn(st.windows,id));
  return missing.length?failure('unknown-target','A member window does not exist',{ids:missing}):null;
 };
 const handleFor=id=>{
  let h=handles.get(id);
  if(h)return h;
  const gone=()=>failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
  h=Object.freeze({
   id,
   get exists(){return find(id)!==undefined;},
   get link(){const l=find(id);return l&&viewOf(state(),l);},
   get members(){return this.link?.members??[];},
   get enabled(){return find(id)?.enabled??false;},
   get status(){const l=find(id);return l?statusOf(state(),l):{state:'removed',reasons:[]};},
   enable:o=>connection.enable(id,o),disable:()=>connection.disable(id),toggle:o=>connection.toggle(id,o),
   update:(patch,o)=>connection.update(id,patch,o),remove:()=>connection.remove(id),
   realign:()=>connection.realign(id),
   toString:()=>id,toJSON:()=>id,
  });
  handles.set(id,h);
  return h;
 };
 let sequence=0;
 const nextId=()=>{
  const taken=new Set(readLinks(state()).links.map(l=>l.id));
  let id;
  do id=`link-${++sequence}`;while(taken.has(id));
  return id;
 };
 // The ids of generated links start after the highest one already in the workspace.
 for(const l of readLinks(state()).links){const n=/^link-(\d+)$/.exec(l.id);if(n)sequence=Math.max(sequence,Number(n[1]));}

 // ---- edits
 const planned=(st,list,only,start)=>{
  const active=list.filter(l=>l.enabled&&suspensions(st,l).length===0);
  return plan(st,active,{only:new Set(only),start});
 };
 const edit=(name,id,build,{placing=true}={})=>{
  const bad=guard();if(bad)return bad;
  const st=state();
  const built=build(st);
  if(!built.ok)return built;
  const {list,op}=built;
  let moves=[];
  if(placing&&list.some(l=>l.id===id&&l.enabled)){
   const p=planned(st,list,[id]);
   if(!p.ok)return p.failure;
   moves=p.moves;
  }
  const out=run(name,m=>{place(m,moves);op(m);},{result:()=>({link:handleFor(id),moved:Object.freeze(moves.map(x=>Object.freeze(x)))})});
  return out;
 };
 const connection={
  get closed(){return closed;},
  get links(){return links();},
  get problems(){return readLinks(state()).problems;},
  link:id=>{const l=find(id);return l?handleFor(id):undefined;},
  /** Link windows: one history step for the link and every placement it caused. */
  add(spec,{place:placing=true}={}){
   const bad=guard();if(bad)return bad;
   if(!isObject(spec))return failure('invalid-input','A link is an object');
   const st=state();
   const id=spec.id??nextId();
   if(!validLinkId(id))return failure('invalid-input','A link needs a string id of 1 to 96 characters',{option:'id'});
   if(find(id))return failure('duplicate-link',`A link named ${JSON.stringify(id)} exists`,{id});
   const checked=complete(spec,id);
   if(!checked.ok)return checked;
   const missing=ensureWindows(st,checked.link.members);
   if(missing)return missing;
   const link=checked.link;
   return edit('Link windows',id,s=>({ok:true,list:[...readLinks(s).links,link],op:m=>m.addRule(carrier(link))}),{placing});
  },
  /** Change a link's members or options. The id never changes. */
  update(id,patch,{place:placing=true}={}){
   const bad=guard();if(bad)return bad;
   const existing=find(id);
   if(!existing)return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   if(!isObject(patch))return failure('invalid-input','A link patch is an object');
   if('id' in patch&&patch.id!==id)return failure('invalid-input','A link keeps its id; remove it and add another to rename',{option:'id'});
   const checked=complete(patch,id,existing);
   if(!checked.ok)return checked;
   const st=state(),missing=ensureWindows(st,checked.link.members);
   if(missing)return missing;
   const link=checked.link;
   return edit('Change link',id,s=>({ok:true,list:readLinks(s).links.map(l=>l.id===id?link:l),op:m=>m.replaceRule(RULE_PREFIX+id,carrier(link))}),{placing});
  },
  remove(id){
   const bad=guard();if(bad)return bad;
   if(!find(id))return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   return edit('Unlink windows',id,()=>({ok:true,list:[],op:m=>m.removeRule(RULE_PREFIX+id)}),{placing:false});
  },
  /** Turn a link on. By default the windows are placed to satisfy it first (one step); `{ place: false }` only flips the flag, and the next edit of a member repairs the group. */
  enable(id,{place:placing=true}={}){
   const bad=guard();if(bad)return bad;
   const existing=find(id);
   if(!existing)return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   return edit('Enable link',id,s=>({ok:true,list:readLinks(s).links.map(l=>l.id===id?{...l,enabled:true}:l),op:m=>m.enableRule(RULE_PREFIX+id)}),{placing});
  },
  disable(id){
   const bad=guard();if(bad)return bad;
   if(!find(id))return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   return edit('Disable link',id,()=>({ok:true,list:[],op:m=>m.disableRule(RULE_PREFIX+id)}),{placing:false});
  },
  toggle(id,o){const l=find(id);return l?(l.enabled?connection.disable(id):connection.enable(id,o)):failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});},
  /** Place the members of a link (or of every enabled link) where the links want them: one step, nothing moves unless it must. */
  realign(id){
   const bad=guard();if(bad)return bad;
   const st=state(),all=readLinks(st).links;
   if(id!==undefined&&!all.some(l=>l.id===id))return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   const only=id===undefined?all.filter(l=>l.enabled).map(l=>l.id):[id];
   const p=planned(st,all,only);
   if(!p.ok)return p.failure;
   return run('Realign linked windows',m=>place(m,p.moves),{result:()=>({moved:Object.freeze(p.moves.map(x=>Object.freeze(x)))})});
  },
  /** Remove every link that has a member that no longer exists: one step. */
  prune(){
   const bad=guard();if(bad)return bad;
   const st=state(),gone=readLinks(st).links.filter(l=>l.members.some(id=>!Object.hasOwn(st.windows,id)));
   if(!gone.length)return {ok:true,outcome:'unchanged',removed:[]};
   return run('Remove stale links',m=>{for(const l of gone)m.removeRule(RULE_PREFIX+l.id);},{result:()=>({removed:gone.map(l=>l.id)})});
  },
 };

 // ---- bypass
 const gestures=new Set();
 let held=0,once=false;
 const bypassListeners=new Set();
 const announce=()=>{for(const l of [...bypassListeners])l(bypass.active);};
 const bypass={
  /** Whether the next gesture or command ignores the links. */
  get active(){return held>0||once;},
  get pending(){return once;},
  /** The accessible equivalent of the modifier: the next gesture (or one command) ignores the links, then they resume. */
  next(){once=true;announce();},
  cancel(){once=false;announce();},
  /** Ignore the links while held; release it (or dispose it) to resume. */
  hold(){held+=1;announce();return disposable(()=>{held=Math.max(0,held-1);announce();});},
  /** Hold the bypass while a key is down on `target` (default Alt), and release it on keyup, blur and dispose. */
  attach(target=globalThis.document,{key='Alt',window:win=globalThis.window}={}){
   if(!target||typeof target.addEventListener!=='function')throw new TypeError('bypass.attach needs an event target');
   let hold=null;
   const down=e=>{if(e.key===key&&!hold)hold=bypass.hold();};
   const up=e=>{if(e.key===key&&hold){hold.dispose();hold=null;}};
   const blur=()=>{if(hold){hold.dispose();hold=null;}};
   target.addEventListener('keydown',down);target.addEventListener('keyup',up);win?.addEventListener?.('blur',blur);
   return disposable(()=>{target.removeEventListener('keydown',down);target.removeEventListener('keyup',up);win?.removeEventListener?.('blur',blur);blur();});
  },
  subscribe(listener){bypassListeners.add(listener);return disposable(()=>bypassListeners.delete(listener));},
 };
 const decorate=command=>{
  if(!isObject(command)||!GEOMETRY.has(command.type))return {command,finish:()=>{}};
  const intent=command.intent,gid=intent?.id??command.gesture,phase=intent?.phase;
  let on=false,finish=()=>{};
  if(phase==='cancel'||phase==='restore'){if(gid)gestures.delete(gid);return {command,finish};}
  if(gid&&gestures.has(gid))on=true;
  else if(bypass.active){
   on=true;
   if(gid){gestures.add(gid);if(gestures.size>64)gestures.delete(gestures.values().next().value);}
   if(once){once=false;announce();}
  }
  if(gid&&on&&phase==='commit')finish=()=>gestures.delete(gid);
  if(!on)return {command,finish};
  const names=command.bypass===true?true:[...(Array.isArray(command.bypass)?command.bypass:[]),POLICY_NAME];
  return {command:{...command,bypass:names},finish};
 };

 // ---- the manager hooks
 const rejectionListeners=new Set();
 let reflowing=false,openGesture=0,pending=false,scheduled=false;
 const intended=new Map();
 const remember=st=>{
  if(reflowing)return;
  for(const link of readLinks(st).links)for(const id of link.members){
   const w=Object.hasOwn(st.windows,id)?st.windows[id]:undefined;
   if(w&&[w.placement.x,w.placement.y,w.placement.width,w.placement.height].every(finite))intended.set(id,rectOf(w.placement));
  }
 };
 remember(state());
 const unsubscribe=wm.subscribe((st,events,command)=>{
  remember(st);
  for(const event of events??[]){
   if(event?.type!=='command/rejected'||event.reason!=='policy-violation'||typeof event.detail?.reason!=='string'||!event.detail.reason.startsWith('link-'))continue;
   const info=describeRejection(event,command);
   for(const l of [...rejectionListeners])l(info);
  }
 });
 releases.add(unsubscribe);
 const unwatch=typeof wm.subscribeGestures==='function'?wm.subscribeGestures(({intent})=>{
  if(intent.phase==='start'||intent.phase==='update')openGesture=1;
  else if(ENDS.has(intent.phase)){openGesture=0;if(pending)queue();}
 }):null;
 if(unwatch)releases.add(unwatch);
 const queue=()=>{
  if(scheduled||closed)return;
  scheduled=true;
  schedule(()=>{scheduled=false;if(closed)return;if(openGesture){pending=true;return;}pending=false;connection.reflow();});
 };
 const unstage=stage.subscribe(()=>{if(openGesture)pending=true;else queue();});
 releases.add(unstage);
 /** Fit the linked windows to the stage as it is now: staged bounds, no manager re-creation, no undo step. A stage that is hidden, zero-sized or too small for a group leaves that group where it was, and a later, larger stage puts it back where it was meant to be. */
 connection.reflow=()=>{
  const bad=guard();if(bad)return bad;
  const st=state(),active=readLinks(st).links.filter(l=>l.enabled&&suspensions(st,l).length===0);
  const where=region(st);
  const groups=[];
  if(!where.ok){
   for(const comp of partition(active))groups.push({links:comp.links.map(l=>l.id),state:'waiting',reason:where.reason});
   return {ok:true,outcome:'unchanged',groups,stage:where};
  }
  let moved=0;
  for(const comp of partition(active)){
   const ids=comp.links.map(l=>l.id);
   const start=Object.fromEntries(comp.members.filter(id=>intended.has(id)).map(id=>[id,intended.get(id)]));
   const complete=comp.members.every(id=>start[id]);
   const p=plan(st,comp.links,{start:complete?start:undefined});
   if(!p.ok){groups.push({links:ids,state:p.failure.reason==='infeasible'?'infeasible':'waiting',reason:p.failure.reason,detail:p.failure.detail});continue;}
   if(!p.moves.length){groups.push({links:ids,state:'unchanged'});continue;}
   reflowing=true;
   let out;
   try{out=wm.transaction(m=>place(m,p.moves,{history:false}),{name:'Reflow linked windows'});}finally{reflowing=false;}
   if(out.ok){moved+=p.moves.length;groups.push({links:ids,state:'moved',moved:p.moves.map(x=>x.id)});}
   else groups.push({links:ids,state:'rejected',reason:out.failed?.reason??out.reason,detail:out.failed?.detail??out.detail});
  }
  return {ok:true,outcome:moved?'applied':'unchanged',groups,stage:where};
 };
 const gate=fn=>(...args)=>{const bad=guard();return bad??fn(...args);};
 return Object.assign(connection,{
  bypass,
  /** Pass this to `attachInput({ dispatch })` so a held modifier (or `bypass.next()`) ignores the links for the whole gesture. */
  dispatch(command,meta){
   const bad=guard();if(bad)return bad;
   const {command:next,finish}=decorate(command);
   try{return wm.dispatch(next,meta);}finally{finish();}
  },
  /** What a command would do, with nothing changed: the manager's `simulate` with the bypass applied, plus where each linked window would go. */
  preview(commandOrFn,options){
   const bad=guard();if(bad)return bad;
   const before=state();
   let out;
   if(typeof commandOrFn==='function')out=wm.simulate(commandOrFn,options);
   else out=wm.simulate(decorateDry(commandOrFn),before,options);
   const after=out.state,moves=[];
   if(out.ok)for(const id of Object.keys(after.windows)){
    const a=before.windows[id]?.placement,b=after.windows[id].placement;
    if(a&&b&&!sameRect(rectOf(a),rectOf(b)))moves.push({id,from:rectOf(a),to:rectOf(b)});
   }
   return {...out,moves};
  },
  /** Listen for the refusals the links caused, with the reasons in `blockedBy`. Returns a disposable. */
  onRejected(listener){
   if(typeof listener!=='function')throw new TypeError('onRejected takes a function');
   rejectionListeners.add(listener);
   return disposable(()=>rejectionListeners.delete(listener));
  },
  /** The links as plain, versioned data (no callbacks, no references): the same document `import` reads. */
  export(){return exportLinks(state());},
  /** Replace or merge links from a document, placing the windows, in one step. */
  import(doc,{mode='replace',place:placing=true}={}){
   const bad=guard();if(bad)return bad;
   const read=checkLinkDocument(doc);
   if(!read.ok)return read;
   const st=state(),existing=readLinks(st).links;
   const missing=ensureWindows(st,[...new Set(read.links.flatMap(l=>l.members))]);
   if(missing)return missing;
   const incoming=new Set(read.links.map(l=>l.id)),keep=mode==='merge'?existing.filter(l=>!incoming.has(l.id)):[];
   if(mode!=='merge'&&mode!=='replace')return failure('invalid-input','mode is "replace" or "merge"',{option:'mode'});
   const list=[...keep,...read.links];
   let moves=[];
   if(placing){const p=planned(st,list,read.links.filter(l=>l.enabled).map(l=>l.id));if(!p.ok)return p.failure;moves=p.moves;}
   const rule=l=>RULE_PREFIX+l.id;
   return run('Import links',m=>{
    place(m,moves);
    for(const l of existing)if(mode==='replace'||incoming.has(l.id))m.removeRule(rule(l));
    for(const l of read.links)m.addRule(carrier(l));
   },{result:()=>({links:read.links.map(l=>l.id),moved:Object.freeze(moves)})});
  },
  /** Restore a saved workspace (`wm.snapshot()` data or its JSON string). Link data is checked first; a refusal changes nothing, in the manager or in the links. */
  restore(saved){
   const bad=guard();if(bad)return bad;
   let data=saved;
   if(typeof saved==='string'){try{data=JSON.parse(saved);}catch{return failure('malformed','The saved workspace is not JSON');}}
   if(!isObject(data))return failure('malformed','A saved workspace is an object');
   const rules=data.config?.rules;
   if(rules!==undefined&&!Array.isArray(rules))return failure('malformed','config.rules is a list');
   for(const rule of rules??[]){const item=decode(rule);if(item&&!item.ok)return {...item,ok:false,outcome:'rejected'};}
   const out=wm.restoreState(data);
   if(!out.ok)return {...fromManager(out,'restore-failed'),reason:out.reason??'restore-failed'};
   const st=state(),read=readLinks(st).links;
   return {ok:true,outcome:out.outcome,links:read.map(l=>l.id),suspended:read.filter(l=>l.enabled&&suspensions(st,l).length).map(l=>({id:l.id,reasons:suspensions(st,l)})),wa:out};
  },
  dispose(){
   if(closed)return;
   closed=true;
   const errors=[];
   for(const release of [...releases].reverse())try{release();}catch(error){errors.push(error);}
   releases.clear();listeners.clear();rejectionListeners.clear();bypassListeners.clear();gestures.clear();held=0;once=false;
   if(errors.length)throw errors.length===1?errors[0]:new AggregateError(errors,'Several releases failed');
  },
  [Symbol.dispose](){connection.dispose();},
 });
 function decorateDry(command){return decorate(command).command;}
};
/** The links as a versioned plain-data document. */
export const exportLinks=st=>({kind:'constrain/window-algebra/links',version:LINK_VERSION,links:readLinks(st).links.map(l=>({id:l.id,members:[...l.members],axis:l.axis,order:l.order,gap:l.gap,size:l.size,align:l.align,enabled:l.enabled}))});
/** Validate a links document without touching anything. `{ ok: true, links }` or a rejection: `malformed`, `unsupported-version`, `future-version`. */
export const checkLinkDocument=doc=>{
 if(!isObject(doc)||doc.kind!=='constrain/window-algebra/links'||!Array.isArray(doc.links))return failure('malformed','Not a links document');
 if(!Number.isInteger(doc.version))return failure('malformed','A links document has an integer version');
 if(doc.version<1)return failure('unsupported-version',`Links document version ${doc.version} is older than any readable version`,{version:doc.version});
 if(doc.version>LINK_VERSION)return failure('future-version',`Links document version ${doc.version} was saved by a newer release (this one reads ${LINK_VERSION})`,{version:doc.version});
 const links=[],seen=new Set();
 for(const [index,raw] of doc.links.entries()){
  const checked=checkLink(raw);
  if(!checked.ok)return failure('malformed',checked.message,{index,...checked.detail});
  if(seen.has(checked.link.id))return failure('malformed',`Link ${JSON.stringify(checked.link.id)} appears twice`,{index});
  seen.add(checked.link.id);links.push(checked.link);
 }
 return {ok:true,links};
};
/** Turn a `command/rejected` event the links caused into what a host shows: which window, which links, and what blocks the placement. */
export const describeRejection=(event,command)=>{
 const detail=event?.detail??{};
 const blockedBy=detail.blockedBy??[];
 return Object.freeze({window:event?.id??detail.window,command,reason:detail.reason??event?.reason,links:detail.links??[],blockedBy,message:detail.message??sentence(blockedBy),event});
};
