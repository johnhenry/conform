// Persistent snapping for the Window Algebra adapter (constrain#8).
//
// A normal snap places a window once. A deliberate, modified release (a held key, an armed button, or a plain call for the keyboard and
// touch) turns the snap into a link: the candidate is inferred from where the window was dropped, previewed while it is dragged, and
// committed together with the drop as one undo step. Candidates are pure data in a fixed order, so the same drop always chooses the
// same link; nothing here reads the DOM, and a cancelled gesture leaves no link behind.
import {failure,fromManager,readLinks,ineligibleReason,NAMESPACE,MAX_ID_LENGTH} from './window-algebra-links.mjs';
const SIDES=['before','after'],AXES=['x','y'];
const rectOf=p=>({x:p.x,y:p.y,width:p.width,height:p.height});
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const isRect=r=>r&&['x','y','width','height'].every(k=>finite(r[k]))&&r.width>0&&r.height>0;
const text=(a,b)=>a<b?-1:a>b?1:0;
const disposable=fn=>{let done=false;const stop=()=>{if(done)return;done=true;fn();};return Object.assign(()=>stop(),{dispose:stop,[Symbol.dispose]:stop,get closed(){return done;}});};
/** Where a window of `size` lands beside `target` on `axis`, `side` of it, `gap` away, aligned at `align` on the other axis. */
const landing=(rect,target,axis,side,gap,align,size)=>{
 const out={...rect};
 if(size==='width'||size==='both')out.width=target.width;
 if(size==='height'||size==='both')out.height=target.height;
 const main=axis==='x'?['x','width']:['y','height'],cross=axis==='x'?['y','height']:['x','width'];
 out[main[0]]=side==='after'?target[main[0]]+target[main[1]]+gap:target[main[0]]-gap-out[main[1]];
 out[cross[0]]=align==='start'?target[cross[0]]:align==='center'?target[cross[0]]+(target[cross[1]]-out[cross[1]])/2:target[cross[0]]+target[cross[1]]-out[cross[1]];
 return out;
};
/** The links a window could take from where it was dropped, nearest first. Pure and deterministic.
 *  `others` are `{ id, rect }` in placement coordinates. A candidate beside a window needs the facing edges within `threshold` and the other axis aligned (start, center or end) within `threshold`.
 *  `gap: 'measured'` (default) keeps the distance the window was dropped at, rounded to a whole unit (0 is flush: `kind: 'edge'`); a number snaps to that gap (the facing edges must be within `threshold` of it). */
export const snapCandidates=(window,others,{threshold=24,gap='measured',size='none',axes=AXES,links=[]}={})=>{
 if(!window||typeof window.id!=='string'||!isRect(window.rect))throw new TypeError('snapCandidates needs the dropped window as { id, rect }');
 if(!Array.isArray(others))throw new TypeError('others is a list of { id, rect }');
 if(!finite(threshold)||threshold<0)throw new TypeError('threshold is a number of at least 0');
 if(gap!=='measured'&&(!finite(gap)||gap<0))throw new TypeError('gap is "measured" or a number of at least 0');
 if(!['width','height','both','none'].includes(size))throw new TypeError('size is "width", "height", "both" or "none"');
 const candidates=[],skipped=[];
 const W=window.rect;
 for(const other of [...others].sort((a,b)=>text(a.id,b.id))){
  if(other.id===window.id||!isRect(other.rect))continue;
  const T=other.rect;
  const existing=links.find(l=>l.members.includes(window.id)&&l.members.includes(other.id));
  for(const axis of axes){
   const main=axis==='x'?['x','width']:['y','height'],cross=axis==='x'?['y','height']:['x','width'];
   for(const side of SIDES){
    const d=side==='after'?W[main[0]]-(T[main[0]]+T[main[1]]):T[main[0]]-(W[main[0]]+W[main[1]]);
    if(d<0)continue;
    const distance=gap==='measured'?d:Math.abs(d-gap);
    if(distance>threshold)continue;
    const offsets={start:W[cross[0]]-T[cross[0]],center:W[cross[0]]+W[cross[1]]/2-(T[cross[0]]+T[cross[1]]/2),end:W[cross[0]]+W[cross[1]]-(T[cross[0]]+T[cross[1]])};
    const align=['start','center','end'].reduce((best,name)=>Math.abs(offsets[name])<Math.abs(offsets[best])-1e-9?name:best,'start');
    const across=Math.abs(offsets[align]);
    if(across>threshold)continue;
    const amount=gap==='measured'?Math.round(d):gap;
    const key=`${other.id}:${axis}:${side}`;
    if(existing){skipped.push({key,target:other.id,reason:'duplicate',link:existing.id});continue;}
    const members=side==='after'?[other.id,window.id]:[window.id,other.id];
    candidates.push({key,window:window.id,target:other.id,axis,side,kind:amount===0?'edge':'gap',gap:amount,align,distance:round(distance),cross:round(across),score:round(distance+across),
     rect:landing(W,T,axis,side,amount,align,size),link:{members,axis,order:'logical',gap:amount,size,align}});
   }
  }
 }
 candidates.sort((a,b)=>a.score-b.score||a.distance-b.distance||a.cross-b.cross||text(a.target,b.target)||AXES.indexOf(a.axis)-AXES.indexOf(b.axis)||SIDES.indexOf(a.side)-SIDES.indexOf(b.side));
 return {candidates,skipped};
};
const round=v=>Math.round(v*1e6)/1e6;
const hash=text=>{let h1=5381,h2=52711;for(const ch of text){const c=ch.charCodeAt(0);h1=((h1<<5)+h1+c)>>>0;h2=((h2<<5)^h2^c)>>>0;h2=Math.imul(h2,16777619)>>>0;}return h1.toString(36)+h2.toString(36);};
const escape=id=>id.replace(/[%+]/g,ch=>ch==='%'?'%25':'%2B');
/** The id of the link a snap makes: the two windows, with the separator escaped, so no two pairs share an id. A long id is cut and ends in a hash of the whole. */
export const snapLinkId=(a,b)=>{
 const id=`snap:${escape(a)}+${escape(b)}`;
 return id.length<=MAX_ID_LENGTH?id:`${id.slice(0,MAX_ID_LENGTH-16)}~${hash(`${a}\u0000${b}`)}`.slice(0,MAX_ID_LENGTH);
};
const idOf=snapLinkId;
/** The persistent-snap controller. `wm` is the manager and `connection` the link connection made for it.
 *  It watches the manager's gestures (a pointer drag, an edit session): while the snap is *active* (the modifier is held, or `arm()` was called, or `hold()` is open) each update previews the link the drop would make, and the release commits the drop and the link as one undo step. A cancel clears the preview and leaves nothing.
 *  A release that cannot become a link (a requirement refuses the placement, the group would not hold) leaves the drop as it was, makes no link, and says why: `onResult(result)` / `onRejected(result)` (options or subscriptions), `snap.lastResult`. */
export const createSnap=(wm,connection,options={})=>{
 if(!wm||typeof wm.subscribeGestures!=='function'||typeof wm.getState!=='function')throw new TypeError('createSnap needs a Window Algebra manager (0.2 or later)');
 if(!connection||typeof connection.add!=='function')throw new TypeError('createSnap needs the connection from floatingWindows(...).connect(wm)');
 const {threshold=24,modifier='Shift',gap='measured',size='none',axes=AXES}=options;
 snapCandidates({id:'a',rect:{x:0,y:0,width:1,height:1}},[],{threshold,gap,size,axes});
 const name=options.name??'Snap and link';
 let closed=false,held=0,armed=false,current=null;
 const listeners=new Set(),resultListeners=new Set(),rejectedListeners=new Set();
 let lastResult=null;
 if(typeof options.onResult==='function')resultListeners.add(options.onResult);
 if(typeof options.onRejected==='function')rejectedListeners.add(options.onRejected);
 const deliver=result=>{lastResult=result;for(const l of [...resultListeners])l(result);if(!result.ok)for(const l of [...rejectedListeners])l(result);return result;};
 const view=()=>Object.freeze({...(current??{phase:'idle',window:undefined,candidates:[],skipped:[],selected:null,preview:null,reason:undefined}),active:held>0||armed,armed});
 const announce=()=>{const v=view();for(const l of [...listeners])l(v);};
 const eligible=id=>{const st=wm.getState();return Object.hasOwn(st.windows,id)&&ineligibleReason(st,id)===null;};
 /** Candidates for window `id` as it is placed now (or at `rect`). */
 const propose=(id,{rect}={})=>{
  if(closed)return failure('disposed','This snap controller was disposed');
  const st=wm.getState();
  if(!eligible(id))return failure('unknown-target',`Window ${JSON.stringify(id)} cannot be linked right now`,{id});
  const others=Object.entries(st.windows).filter(([other,w])=>other!==id&&eligible(other)&&w.workspace===st.windows[id].workspace).map(([other,w])=>({id:other,rect:rectOf(w.placement)}));
  const out=snapCandidates({id,rect:rect??rectOf(st.windows[id].placement)},others,{threshold,gap,size,axes,links:readLinks(st).links});
  return {ok:true,window:id,...out};
 };
 const check=(candidate)=>{
  const spec={...candidate.link,id:idOf(candidate.link.members[0],candidate.link.members[1])};
  const out=connection.add(spec,{dryRun:true});
  return {spec,out};
 };
 const select=(candidates,selected)=>candidates.length?Math.min(Math.max(selected,0),candidates.length-1):-1;
 const refresh=(id,phase,keep)=>{
  const found=propose(id);
  if(!found.ok){current=null;announce();return;}
  const index=select(found.candidates,keep?.selected??0);
  const chosen=index<0?null:found.candidates[index];
  const verdict=chosen?check(chosen):null;
  current={phase,window:id,candidates:found.candidates,skipped:found.skipped,selected:index<0?null:index,
   preview:chosen?{candidate:chosen,spec:verdict.spec,ok:verdict.out.ok,moves:verdict.out.ok?verdict.out.moved:[],...(verdict.out.ok?{}:{failure:verdict.out})}:null};
  announce();
 };
 const bypassed=new Map(),dragged=new Map();
 const stop=wm.subscribeGestures(({intent,command,result})=>{
  if(closed||!intent||!['window/move','window/resize'].includes(command?.type))return;
  const gid=intent.id??command.gesture,id=command.id;
  const phase=intent.phase;
  if(phase==='start'||!bypassed.has(gid)){bypassed.set(gid,Array.isArray(command.bypass)&&command.bypass.includes('constrain/links'));if(bypassed.size>64)bypassed.delete(bypassed.keys().next().value);}
  const skip=bypassed.get(gid)===true;
  if(phase==='cancel'||phase==='restore'){bypassed.delete(gid);dragged.delete(gid);if(current){current=null;announce();}return;}
  if(!(held>0||armed)||skip||!result?.ok||intent.kind==='snap'){
   if(current&&phase!=='commit'){current=null;announce();}
   if(phase==='commit'){bypassed.delete(gid);if(current){current=null;announce();}}
   return;
  }
  if(phase==='start'||phase==='update'){dragged.set(gid,id);refresh(id,'previewing',current&&current.window===id?current:null);return;}
  if(phase==='commit'){
   bypassed.delete(gid);dragged.delete(gid);
   const found=propose(id);
   const wanted=current?.window===id?current.candidates[current.selected??0]?.key:undefined;
   const chosen=found.ok&&found.candidates.length?found.candidates.find(c=>c.key===wanted)??found.candidates[0]:null;
   current=null;
   if(armed){armed=false;}
   if(!chosen){announce();return;}
   // The drop is already committed. The link is checked against the state it left, then made as one step with it, or not at all.
   const {spec,out:dry}=check(chosen);
   if(!dry.ok){deliver({...dry,window:id,candidate:chosen,spec});announce();return;}
   const out=connection.add(spec,{gesture:command.gesture??intent.id,name});
   deliver({...out,window:id,candidate:chosen,spec});
   announce();
  }
 });
 const api={
  get closed(){return closed;},
  get active(){return held>0||armed;},
  get armed(){return armed;},
  get state(){return view();},
  /** What the last release that tried to make a link came to: the connection's result (`ok`, or the refusal with `reason`, `category`), the `window`, the `candidate` and the link `spec`. `null` before one. */
  get lastResult(){return lastResult;},
  threshold,modifier,
  /** The accessible equivalent of the modifier: the next release (and then only that one) keeps its snap as a link. */
  arm(){armed=true;announce();},
  disarm(){armed=false;announce();},
  /** Keep snaps as links while the returned release is held. */
  hold(){held+=1;announce();return disposable(()=>{held=Math.max(0,held-1);announce();});},
  /** Hold while `key` (default the controller's modifier, Shift) is down on `target` (default document); released on keyup, blur and dispose. */
  attach(target=globalThis.document,{key=modifier,window:win=globalThis.window}={}){
   if(!target||typeof target.addEventListener!=='function')throw new TypeError('snap.attach needs an event target');
   let hold=null;
   const down=e=>{if(e.key===key&&!hold)hold=api.hold();};
   const up=e=>{if(e.key===key&&hold){hold.dispose();hold=null;}};
   const blur=()=>{if(hold){hold.dispose();hold=null;}};
   target.addEventListener('keydown',down);target.addEventListener('keyup',up);win?.addEventListener?.('blur',blur);
   return disposable(()=>{target.removeEventListener('keydown',down);target.removeEventListener('keyup',up);win?.removeEventListener?.('blur',blur);blur();});
  },
  propose,
  /** Choose another candidate of the live preview: a number steps forward or back (wrapping), `{ index }` picks one, `{ key }` picks it by its key. `false` when there is no preview or no such candidate. */
  select(choice){
   if(!current||!current.candidates.length)return false;
   const n=current.candidates.length;
   let next;
   if(typeof choice==='number'&&Number.isInteger(choice))next=(((current.selected??0)+choice)%n+n)%n;
   else if(choice&&typeof choice==='object'&&Number.isInteger(choice.index)&&choice.index>=0&&choice.index<n)next=choice.index;
   else if(choice&&typeof choice==='object'&&typeof choice.key==='string')next=current.candidates.findIndex(c=>c.key===choice.key);
   else return false;
   if(next<0)return false;
   refresh(current.window,current.phase,{selected:next});
   return true;
  },
  /** Start an edit session (`wm.beginEdit`) that is labelled with the snap's name while the snap is active, so a release that becomes a link shows it in the undo label. */
  edit(id,editOptions={}){return wm.beginEdit(id,{...editOptions,...(editOptions.label===undefined&&held+(armed?1:0)>0?{label:name}:{})});},
  /** Link window `id` to the target of a candidate as it stands now (the keyboard and touch alternative to a modified release). One undo step. `target`, or `key`, or `index` (default 0) picks the candidate. */
  link(id,{target,key,index=0,place=true,name:label=name,dryRun=false}={}){
   const found=propose(id);
   if(!found.ok)return found;
   const chosen=key!==undefined?found.candidates.find(c=>c.key===key):target!==undefined?found.candidates.find(c=>c.target===target):found.candidates[index];
   if(!chosen)return failure('no-candidate',found.skipped.length&&!found.candidates.length?'The windows are already linked':'No window is close enough to link to',{window:id,skipped:found.skipped});
   const {spec}=check(chosen);
   return {...connection.add(spec,{name:label,place,dryRun}),candidate:chosen};
  },
  /** Remove the link between `id` and `target` (or every link `id` has with a window it was snapped to, when `target` is omitted): one undo step. Other links are untouched. */
  unlink(id,{target}={}){
   const links=readLinks(wm.getState()).links.filter(l=>l.id.startsWith('snap:')&&l.members.includes(id)&&(target===undefined||l.members.includes(target)));
   if(!links.length)return failure('unknown-link',target===undefined?`${id} has no snapped link`:`${id} and ${target} have no snapped link`,{id,target});
   if(links.length===1)return connection.remove(links[0].id,{name:'Unlink windows'});
   const gone=new Set(links.map(l=>l.id));
   const out=wm.transaction(m=>{const rest=readLinks(m.getState()).links.filter(l=>!gone.has(l.id)).map(l=>({...l,members:[...l.members],...(l.span?{span:[...l.span]}:{})}));if(rest.length)m.setExtensionData(NAMESPACE,{links:rest});else m.removeExtensionData(NAMESPACE);},{name:'Unlink windows'});
   return out.ok?{ok:true,outcome:out.outcome,removed:[...gone]}:fromManager(out,'rejected');
  },
  subscribe(listener){listeners.add(listener);return disposable(()=>listeners.delete(listener));},
  /** Hear what every release that tried to make a link came to (see `lastResult`). */
  onResult(listener){if(typeof listener!=='function')throw new TypeError('onResult takes a function');resultListeners.add(listener);return disposable(()=>resultListeners.delete(listener));},
  /** Hear only the releases whose link was refused. */
  onRejected(listener){if(typeof listener!=='function')throw new TypeError('onRejected takes a function');rejectedListeners.add(listener);return disposable(()=>rejectedListeners.delete(listener));},
  cancel(){if(current){current=null;announce();}},
  dispose(){if(closed)return;closed=true;stop();listeners.clear();resultListeners.clear();rejectedListeners.clear();current=null;held=0;armed=false;bypassed.clear();dragged.clear();},
  [Symbol.dispose](){api.dispose();},
 };
 return api;
};
