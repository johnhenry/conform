// The live connection between floating windows and a Window Algebra manager (constrain#4, #5, #6, #7).
//
// Links are state (Window Algebra's extension-data slot, see window-algebra-links.mjs), so every edit below is an ordinary
// manager transaction: one undo step for the link and the placements it caused, atomic, replayable, and saved with the workspace.
// The connection itself holds only what is not state: listeners, the one-gesture bypass, the stage subscription and the
// placements a reflow should return to. Disposing it releases those; the links stay with the workspace.
import {LINK_VERSION,BASE_DOCUMENT_VERSION,fromManager,POLICY_NAME,INTEGRITY_NAME,NAMESPACE,involved,plain,decodeValue,readCarriers,registration,checkLink,readLinks,suspensions,activeLinks,componentOf,failure,categoryOf,validLinkId,overCap} from './window-algebra-links.mjs';
import {solve,sameRect,sentence,contradicts,EPSILON} from './window-algebra-solve.mjs';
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
/** The links a saved workspace holds: from the slot, or from the carrier rules of a 0.2.0 state. A rejection names what is wrong with them. */
const linksOfData=data=>{
 const envelope=data.extensions?.[NAMESPACE];
 if(envelope!==undefined){
  if(!isObject(envelope)||!('value' in envelope))return failure('malformed','The link data is { version, value }');
  const version=envelope.version??0,value=envelope.value;
  if(!Number.isInteger(version)||version<0)return failure('malformed','The link data has no readable version');
  if(version>LINK_VERSION)return failure('future-version',`Link data version ${version} was saved by a newer release (this one reads ${LINK_VERSION})`,{version});
  const migrated=registration.migrate(version,value),read=decodeValue(migrated);
  if(!read)return failure('malformed','The link data is { links: [...] }');
  if(read.problems.length)return failure('malformed',read.problems[0].message,{link:read.problems[0].id,index:read.problems[0].index});
  return {ok:true,links:read.links,legacy:false};
 }
 const rules=data.config?.rules;
 if(rules!==undefined&&!Array.isArray(rules))return failure('malformed','config.rules is a list');
 const read=readCarriers(rules);
 if(read.problems.length){const item=read.problems[0];return failure(item.reason,item.message,{link:item.id,rule:item.rule,...(item.version===undefined?{}:{version:item.version}),...(item.option===undefined?{}:{option:item.option})});}
 return {ok:true,links:read.links,legacy:read.links.length>0,ids:read.ids};
};
/** Build the pure helpers and the connection. `floating` carries `stage`, `policies` and its `options`. */
export const connect=(floating,wm,options={})=>{
 if(!wm||typeof wm.transaction!=='function'||typeof wm.getState!=='function')throw new TypeError('connect needs a Window Algebra manager (createWindowManager)');
 if(typeof wm.setExtensionData!=='function')throw new TypeError('connect needs Window Algebra 0.3 or newer (the extension-data slot the links are kept in)');
 if(!(wm.extensionNamespaces??[]).some(entry=>entry.namespace===NAMESPACE))throw new TypeError(`createWindowManager needs the links registered: createWindowManager({ policies: floating.policies, extensionData: floating.extensionData })`);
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
 const place=(m,moves,{history,gesture}={})=>{
  for(const {id,to} of moves)m.dispatch({type:'window/resize',id,...to,bypass:[POLICY_NAME],...(history===false?{history:false}:{}),...(gesture===undefined?{}:{gesture})});
 };
 const run=(name,body,{result,dryRun=false,gesture,label}={})=>{
  // `gesture` joins the edit to the open gesture's undo step (a persistent snap on release): its commands go straight to the manager, one after another, instead of through a transaction (which would close the gesture).
  const out=dryRun?wm.simulate(body):gesture!==undefined?joined(body,gesture):wm.transaction(body,{name:label??name});
  if(!out.ok)return fromManager(out,'rejected');
  return {ok:true,outcome:out.outcome,edits:out.edits??[],steps:out.steps,...(dryRun?{dryRun:true,state:out.state}:{wa:out}),...(result?result(out):{})};
 };
 const joined=(body,gesture)=>{
  // Every command goes to the manager one after another, to the open gesture's step. The first refusal stops the rest, and what was already applied is put back (the windows, then the links), so the gesture's step ends as the drop alone left it.
  const before=state();
  let failed=null;
  const note=r=>{if(!r.ok&&!failed)failed=r;return r;};
  const guarded=fn=>(...args)=>failed??note(fn(...args));
  body({dispatch:guarded((command,meta)=>wm.dispatch(command,meta)),setExtensionData:guarded((ns,value,meta)=>wm.setExtensionData(ns,value,meta)),removeExtensionData:guarded((ns,meta)=>wm.removeExtensionData(ns,meta))});
  if(!failed)return {ok:true,outcome:'applied'};
  const now=state(),meta={gesture};
  for(const [id,win] of Object.entries(now.windows)){
   const was=before.windows[id]?.placement;
   if(was&&!sameRect(rectOf(was),rectOf(win.placement)))wm.dispatch({type:'window/resize',id,...rectOf(was),bypass:[POLICY_NAME]},meta);
  }
  const slot=before.extensions?.[NAMESPACE];
  if(slot===undefined){if(now.extensions?.[NAMESPACE]!==undefined)wm.removeExtensionData(NAMESPACE,meta);}
  else if(JSON.stringify(now.extensions?.[NAMESPACE]?.value)!==JSON.stringify(slot.value))wm.setExtensionData(NAMESPACE,slot.value,meta);
  return failed;
 };
 /** Write the whole link list into a staged manager (the slot), and drop the carrier rules a 0.2.0 state kept the links in. */
 const persist=(m,st,list,{quiet=false,gesture}={})=>{
  const meta=quiet?{history:false}:gesture!==undefined?{gesture}:undefined;
  const old=readLinks(st);
  if(old.legacy)for(const id of old.carriers)m.dispatch({type:'rule/remove',id,...(quiet?{history:false}:{})});
  if(list.length)m.setExtensionData(NAMESPACE,{links:list.map(plain)},meta);
  else if(st.extensions?.[NAMESPACE]!==undefined)m.removeExtensionData(NAMESPACE,meta);
 };

 /** A state saved by Window Algebra 0.2.0 keeps its links as carrier rules: move them into the slot, quietly (no undo step of its own). */
 const convertLegacy=()=>{
  if(closed)return;
  const st=state(),read=readLinks(st);
  if(!read.legacy||!read.links.length)return;
  wm.transaction(m=>persist(m,st,read.links,{quiet:true}),{name:'Convert links'});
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
  const span=spec.span===undefined?undefined:resolveMembers(spec.span);
  if(span&&!span.ok)return span;
  return checkLink({...(existing??{}),...spec,id,members:resolved.ids,...(span?{span:span.ids}:{}),enabled:spec.enabled??existing?.enabled??true});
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
   enable:o=>connection.enable(id,o),disable:o=>connection.disable(id,o),toggle:o=>connection.toggle(id,o),
   update:(patch,o)=>connection.update(id,patch,o),remove:o=>connection.remove(id,o),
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
 const edit=(name,id,build,{placing=true,history,gesture,dryRun=false,name:label}={})=>{
  const bad=guard();if(bad)return bad;
  const st=state();
  const built=build(st);
  if(!built.ok)return built;
  const {list,around}=built;
  let moves=[];
  if(around!==undefined){const big=overCap(list,around);if(big)return big;}
  if(placing&&list.some(l=>l.id===id&&l.enabled)){
   const p=planned(st,list,[id]);
   if(!p.ok)return p.failure;
   moves=p.moves;
  }else if(around!==undefined){
   // Not placing: the links must still be able to hold together, whatever the windows are.
   const bad=contradicts(list);if(bad)return bad;
  }
  return run(name,m=>{place(m,moves,{history,gesture});persist(m,st,list,{quiet:history===false,gesture});},{dryRun,gesture,label,result:()=>({...(dryRun?{}:{link:handleFor(id)}),moved:Object.freeze(moves.map(x=>Object.freeze(x)))})});
 };
 const connection={
  get closed(){return closed;},
  get links(){return links();},
  get problems(){return readLinks(state()).problems;},
  link:id=>{const l=find(id);return l?handleFor(id):undefined;},
  /** Link windows: one history step for the link and every placement it caused. */
  add(spec,opts={}){
   const {place:placing=true}=opts;
   const bad=guard();if(bad)return bad;
   if(!isObject(spec))return failure('invalid-input','A link is an object');
   const st=state();
   const id=spec.id??nextId();
   if(!validLinkId(id))return failure('invalid-input','A link needs a string id of 1 to 96 characters',{option:'id'});
   if(find(id))return failure('duplicate-link',`A link named ${JSON.stringify(id)} exists`,{id});
   const checked=complete(spec,id);
   if(!checked.ok)return checked;
   const missing=ensureWindows(st,involved(checked.link));
   if(missing)return missing;
   const link=checked.link;
   return edit('Link windows',id,s=>({ok:true,list:[...readLinks(s).links,link],around:link.members[0],}),{...opts,placing});
  },
  /** Change a link's members or options. The id never changes. */
  update(id,patch,opts={}){
   const {place:placing=true}=opts;
   const bad=guard();if(bad)return bad;
   const existing=find(id);
   if(!existing)return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   if(!isObject(patch))return failure('invalid-input','A link patch is an object');
   if('id' in patch&&patch.id!==id)return failure('invalid-input','A link keeps its id; remove it and add another to rename',{option:'id'});
   const checked=complete(patch,id,existing);
   if(!checked.ok)return checked;
   const st=state(),missing=ensureWindows(st,involved(checked.link));
   if(missing)return missing;
   const link=checked.link;
   return edit('Change link',id,s=>({ok:true,list:readLinks(s).links.map(l=>l.id===id?link:l),around:link.members[0]}),{...opts,placing});
  },
  remove(id,opts={}){
   const bad=guard();if(bad)return bad;
   if(!find(id))return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   return edit('Unlink windows',id,s=>({ok:true,list:readLinks(s).links.filter(l=>l.id!==id)}),{...opts,placing:false});
  },
  /** Turn a link on. By default the windows are placed to satisfy it first (one step); `{ place: false }` only flips the flag, and the next edit of a member repairs the group. */
  enable(id,opts={}){
   const {place:placing=true}=opts;
   const bad=guard();if(bad)return bad;
   const existing=find(id);
   if(!existing)return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   return edit('Enable link',id,s=>({ok:true,list:readLinks(s).links.map(l=>l.id===id?{...l,enabled:true}:l),around:existing.members[0]}),{...opts,placing});
  },
  disable(id,opts={}){
   const bad=guard();if(bad)return bad;
   if(!find(id))return failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});
   return edit('Disable link',id,s=>({ok:true,list:readLinks(s).links.map(l=>l.id===id?{...l,enabled:false}:l)}),{...opts,placing:false});
  },
  toggle(id,o){const l=find(id);return l?(l.enabled?connection.disable(id,o):connection.enable(id,o)):failure('unknown-link',`No link named ${JSON.stringify(id)}`,{id});},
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
   return run('Remove stale links',m=>persist(m,st,readLinks(st).links.filter(l=>!gone.includes(l))),{result:()=>({removed:gone.map(l=>l.id)})});
  },
 };

 // ---- bypass
 // Whether each open gesture was started bypassed: decided when it starts and kept until it ends, whatever the key does after.
 const gestures=new Map();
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
 const preferences=()=>(wm.policies??[]).filter(p=>p.kind==='preference').map(p=>p.name);
 /** Apply the bypass to one command. `dry` (a preview) reads the decision and records or consumes nothing. */
 const decorate=(command,{dry=false}={})=>{
  if(!isObject(command)||!GEOMETRY.has(command.type))return {command,finish:()=>{}};
  const intent=command.intent,gid=intent?.id??command.gesture,phase=intent?.phase;
  if(phase==='cancel'||phase==='restore'){if(gid&&!dry)gestures.delete(gid);return {command,finish:()=>{}};}
  let on;
  if(gid&&gestures.has(gid))on=gestures.get(gid);
  else{
   on=bypass.active;
   if(!dry){
    if(on&&once){once=false;announce();}
    if(gid){gestures.set(gid,on);if(gestures.size>64)gestures.delete(gestures.keys().next().value);}
   }
  }
  const finish=gid&&!dry&&phase==='commit'?()=>gestures.delete(gid):()=>{};
  if(!on)return {command,finish};
  // `true` means every preference; ours is one, named, so the explicit name is added to what the caller asked for.
  const asked=Array.isArray(command.bypass)?command.bypass:command.bypass===true?preferences():[];
  return {command:{...command,bypass:[...new Set([...asked,POLICY_NAME])]},finish};
 };

 // ---- the manager hooks
 const rejectionListeners=new Set();
 const REFLOW='constrain/reflow';
 let reflowing=false,pending=false,scheduled=false,repairing=false;
 // The gestures that are open (id -> the window they move). A gesture that ends without a commit or cancel (an edit session
 // superseded, its window closed, undo, load) is dropped when that happens, so a reflow never waits for it forever.
 const open=new Map();
 const intended=new Map();
 const remember=st=>{
  if(reflowing)return;
  for(const link of readLinks(st).links)for(const id of involved(link)){
   const w=Object.hasOwn(st.windows,id)?st.windows[id]:undefined;
   if(w&&[w.placement.x,w.placement.y,w.placement.width,w.placement.height].every(finite))intended.set(id,rectOf(w.placement));
  }
 };
 remember(state());
 stage.read();
 const touched=command=>{
  if(!command)return [];
  if(command.type==='transaction')return (command.commands??[]).flatMap(touched);
  return typeof command.id==='string'?[{id:command.id,gesture:command.intent?.id??command.gesture}]:[];
 };
 const queue=()=>{
  if(scheduled||closed)return;
  scheduled=true;
  schedule(()=>{scheduled=false;if(closed)return;if(open.size){pending=true;return;}pending=false;connection.reflow();});
 };
 /** A member's size limits changed: the group is repaired in place (not an undo step of its own: it rides with the change). */
 const repair=id=>{
  const st=state(),comp=componentOf(activeLinks(st),id);
  if(!comp)return;
  const p=plan(st,comp.links);
  if(!p.ok){
   const detail=p.failure.detail??{};
   const info=describeRejection({id,reason:'policy-violation',detail:{reason:'link-infeasible',links:comp.links.map(l=>l.id),blockedBy:detail.blockedBy??[],message:p.failure.message}},{type:'window/set-constraints',id});
   for(const l of [...rejectionListeners])l(info);
   return;
  }
  if(!p.moves.length)return;
  repairing=true;
  try{wm.transaction(m=>place(m,p.moves,{history:false}),{name:'Repair linked windows'});}finally{repairing=false;}
 };
 const unsubscribe=wm.subscribe((st,events,command)=>{
  remember(st);
  if(command===null){if(!(events??[]).every(e=>e?.type==='state/load-rejected')){open.clear();convertLegacy();queue();}}
  else{
   for(const {id,gesture} of touched(command))for(const [gid,target] of open)if(target===id&&gid!==gesture)open.delete(gid);
  }
  for(const [gid,target] of open)if(!Object.hasOwn(st.windows,target))open.delete(gid);
  if(!open.size&&pending)queue();
  for(const event of events??[]){
   if(event?.type==='window/constrained'&&!repairing&&!reflowing&&typeof event.id==='string'){repair(event.id);continue;}
   if(event?.type!=='command/rejected'||event.reason!=='policy-violation'||typeof event.detail?.reason!=='string'||!event.detail.reason.startsWith('link-'))continue;
   const hosts=(wm.policies??[]).filter(p=>p.kind==='requirement'&&p.name!==INTEGRITY_NAME).map(p=>p.name);
   const raw=describeRejection(event,command);
   const info=Object.freeze({...raw,blockedBy:raw.blockedBy.map(item=>item?.kind==='host-policy'&&!item.policies?.length?{...item,policies:hosts}:item)});
   for(const l of [...rejectionListeners])l(info);
  }
 });
 releases.add(unsubscribe);
 convertLegacy();
 const unwatch=typeof wm.subscribeGestures==='function'?wm.subscribeGestures(({intent,command})=>{
  const gid=intent.id??command?.gesture;
  if(intent.phase==='start'||intent.phase==='update'){if(gid!==undefined&&typeof command?.id==='string')open.set(gid,command.id);}
  else if(ENDS.has(intent.phase)){if(gid!==undefined)open.delete(gid);if(!open.size&&pending)queue();}
 }):null;
 if(unwatch)releases.add(unwatch);
 const unstage=stage.subscribe(()=>{if(open.size)pending=true;else queue();});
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
  const batches=[];
  for(const comp of partition(active)){
   const ids=comp.links.map(l=>l.id);
   const start=Object.fromEntries(comp.members.filter(id=>intended.has(id)).map(id=>[id,intended.get(id)]));
   const complete=comp.members.every(id=>start[id]);
   const p=plan(st,comp.links,{start:complete?start:undefined});
   if(!p.ok){groups.push({links:ids,state:p.failure.reason==='infeasible'?'infeasible':'waiting',reason:p.failure.reason,detail:p.failure.detail});continue;}
   if(!p.moves.length){groups.push({links:ids,state:'unchanged'});continue;}
   batches.push({ids,moves:p.moves});
  }
  // One transaction for every group: one command per window per stage change, never one per group.
  let moved=0;
  const apply=list=>{
   reflowing=true;
   try{return wm.transaction(m=>{for(const b of list)place(m,b.moves,{history:false,gesture:REFLOW});},{name:'Reflow linked windows'});}finally{reflowing=false;}
  };
  const report=(list,out)=>{
   for(const b of list){
    if(out.ok){moved+=b.moves.length;groups.push({links:b.ids,state:'moved',moved:b.moves.map(x=>x.id)});}
    else groups.push({links:b.ids,state:'rejected',reason:out.failed?.reason??out.reason,detail:out.failed?.detail??out.detail});
   }
  };
  if(batches.length){
   const out=apply(batches);
   if(out.ok||batches.length===1)report(batches,out);
   else for(const b of batches)report([b],apply([b]));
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
  import(doc,opts={}){
   const {mode='replace',place:placing=true,only,restoring}=opts;
   const bad=guard();if(bad)return bad;
   const read=checkLinkDocument(doc);
   if(!read.ok)return read;
   const st=state(),existing=readLinks(st).links;
   const missing=ensureWindows(st,[...new Set(read.links.flatMap(l=>involved(l)))]);
   if(missing)return missing;
   const incoming=new Set(read.links.map(l=>l.id)),keep=mode==='merge'?existing.filter(l=>!incoming.has(l.id)):[];
   if(mode!=='merge'&&mode!=='replace')return failure('invalid-input','mode is "replace" or "merge"',{option:'mode'});
   const list=[...keep,...read.links];
   const big=overCap(list);if(big)return big;
   let moves=[],restored=[],from=st;
   // `restoring` ({ id: rect }) puts windows back where they were in the same step, before the links are placed from there: nothing is ever active and violated in between.
   if(restoring!==undefined){
    if(!isObject(restoring))return failure('invalid-input','restoring is { id: rect }',{option:'restoring'});
    const back=Object.entries(restoring).filter(([id,rect])=>Object.hasOwn(st.windows,id)&&isObject(rect)&&!sameRect(rectOf(st.windows[id].placement),rect));
    restored=back.map(([id])=>id);
    if(back.length)from={...st,windows:{...st.windows,...Object.fromEntries(back.map(([id,rect])=>[id,{...st.windows[id],placement:{...st.windows[id].placement,...rectOf(rect)}}]))}};
   }
   // `only` limits placing to the named links (a reconcile that changes one group places that group, not every link in the list).
   const target=only===undefined?read.links.filter(l=>l.enabled).map(l=>l.id):only;
   if(placing){const p=planned(from,list,target);if(!p.ok)return p.failure;moves=p.moves;}
   else{const bad=contradicts(list);if(bad)return bad;}
   const {history,gesture,dryRun=false,name:label}=opts;
   const back=restored.map(id=>({id,to:rectOf(restoring[id])}));
   return run('Import links',m=>{place(m,back,{history,gesture});place(m,moves,{history,gesture});persist(m,st,list,{quiet:history===false,gesture});},{dryRun,gesture,label,result:()=>({links:read.links.map(l=>l.id),moved:Object.freeze(moves),...(restoring===undefined?{}:{restored})})});
  },
  /** Restore a saved workspace (`wm.snapshot()` data or its JSON string). Link data is checked first; a refusal changes nothing, in the manager or in the links. */
  restore(saved){
   const bad=guard();if(bad)return bad;
   let data=saved;
   if(typeof saved==='string'){try{data=JSON.parse(saved);}catch{return failure('malformed','The saved workspace is not JSON');}}
   if(!isObject(data))return failure('malformed','A saved workspace is an object');
   const read=linksOfData(data);
   if(!read.ok)return read;
   // Links that cannot all hold, or a group past the cap, are refused before anything changes.
   const tooBig=overCap(read.links);if(tooBig)return tooBig;
   const clash=contradicts(read.links);if(clash)return clash;
   // A state saved by Window Algebra 0.2.0 carries its links as rules: they are converted into the slot right after, quietly, as the restore's own step.
   const out=wm.restoreState(data);
   if(!out.ok)return {...fromManager(out,'restore-failed'),reason:out.reason??'restore-failed'};
   const st=state(),now=readLinks(st).links;
   return {ok:true,outcome:out.outcome,links:now.map(l=>l.id),suspended:now.filter(l=>l.enabled&&suspensions(st,l).length).map(l=>({id:l.id,reasons:suspensions(st,l)})),wa:out};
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
 function decorateDry(command){return decorate(command,{dry:true}).command;}
};
/** The links as a versioned plain-data document. */
/** A links document for a list of link records: version 3 only when a link spans (an older reader can read the rest). */
export const linksDocument=list=>({kind:'constrain/window-algebra/links',version:list.some(l=>l.span?.length)?LINK_VERSION:BASE_DOCUMENT_VERSION,links:list.map(l=>({id:l.id,members:[...l.members],axis:l.axis,order:l.order,gap:l.gap,size:l.size,align:l.align,enabled:l.enabled,...(l.span?.length?{span:[...l.span]}:{})}))});
export const exportLinks=st=>linksDocument(readLinks(st).links);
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
