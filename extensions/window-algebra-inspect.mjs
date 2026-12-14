// Seeing and explaining links (constrain#9).
//
// Pure descriptions first: the rules a link stands for, the geometry to draw (edges, distances, group outlines), which fields an edit
// requested, adjusted or moved indirectly and the rules behind each, and the ways out of a refusal. `createLinkOverlay` then draws
// them with Window Algebra's overlay, which only annotates the stage: it never takes a click, never moves focus and never touches
// history. Nothing here imports Window Algebra; the overlay and the manager are the ones the host hands in.
import {readLinks,involved,failure,fromManager,POLICY_NAME} from './window-algebra-links.mjs';
const GEOMETRY=['x','y','width','height'];
const rectOf=p=>({x:p.x,y:p.y,width:p.width,height:p.height});
const round=v=>Math.round(v*100)/100;
const union=rects=>{
 const x=Math.min(...rects.map(r=>r.x)),y=Math.min(...rects.map(r=>r.y));
 return {x,y,width:Math.max(...rects.map(r=>r.x+r.width))-x,height:Math.max(...rects.map(r=>r.y+r.height))-y};
};
const AFTER={x:['x','width'],y:['y','height']};
/** The rules a link stands for, as plain data: what each one relates, which fields of which window it can set, and a sentence for it. */
export const linkRules=link=>{
 const [pos,len]=AFTER[link.axis],[cpos,clen]=AFTER[link.axis==='x'?'y':'x'];
 const rules=[],seq=link.members;
 for(let i=0;i<seq.length-1;i+=1)rules.push({id:`${link.id}:gap:${i}`,kind:'link-gap',link:link.id,windows:[seq[i],seq[i+1]],fields:{[seq[i]]:[pos,len],[seq[i+1]]:[pos]},
  text:`${link.id} keeps ${seq[i]} and ${seq[i+1]} ${link.gap} apart`});
 if(link.size==='width'||link.size==='both')rules.push({id:`${link.id}:size`,kind:'link-size',link:link.id,windows:[...seq],fields:Object.fromEntries(seq.map(id=>[id,['width']])),text:`${link.id} keeps equal widths`});
 if(link.size==='height'||link.size==='both')rules.push({id:`${link.id}:size:height`,kind:'link-size',link:link.id,windows:[...seq],fields:Object.fromEntries(seq.map(id=>[id,['height']])),text:`${link.id} keeps equal heights`});
 rules.push({id:`${link.id}:align`,kind:'link-align',link:link.id,windows:[...seq],fields:Object.fromEntries(seq.map(id=>[id,link.align==='start'?[cpos]:[cpos,clen]])),
  text:`${link.id} aligns their ${link.align==='start'?'start edges':link.align==='end'?'end edges':'centers'}`});
 if(link.span?.length){
  const last=seq.at(-1),first=link.span[0],end=link.span.at(-1);
  rules.push({id:`${link.id}:span`,kind:'link-span',link:link.id,windows:[last,...link.span],fields:{[last]:[cpos,clen],[first]:[cpos],[end]:first===end?[cpos,clen]:[cpos,clen]},text:`${link.id} stretches ${last} across ${link.span.join(' and ')}`});
 }
 return rules;
};
/** The rules of the enabled links in `state` (or a list of link records) that can set `field` of `window`: where a value came from. */
export const traceField=(source,window,field)=>{
 const links=Array.isArray(source)?source:readLinks(source).links;
 return links.filter(l=>l.enabled!==false).flatMap(linkRules).filter(rule=>rule.fields[window]?.includes(field));
};
/** Every window a rule involves: the ones to highlight when someone asks what a rule affects. */
export const affectedBy=rule=>[...new Set(rule?.windows??[])];
const EPS=1e-6;
/** Which native limits of a window are *at work* on `field` for a value `accepted` that was asked as `requested`: a minimum or maximum the value sits on, an increment it was rounded to, an aspect ratio. */
const bindingLimits=(constraints,field,requested,accepted)=>{
 const out=[],rest=[];
 for(const [limit,value] of Object.entries(constraints??{})){
  const dim=field==='width'?'Width':field==='height'?'Height':null;
  if(limit==='aspectRatio'){(dim?(requested!==accepted?out:rest):rest).push([limit,value]);continue;}
  if(!dim||!limit.endsWith(dim)){continue;}
  const kind=limit.slice(0,-dim.length);
  if(kind==='min'||kind==='max')(typeof value==='number'&&Math.abs(accepted-value)<EPS?out:rest).push([limit,value]);
  else if(kind==='width'||kind==='height'||limit==='widthIncrement'||limit==='heightIncrement')(typeof value==='number'&&value>0&&requested!==accepted&&Math.abs(accepted/value-Math.round(accepted/value))*value<1e-4?out:rest).push([limit,value]);
 }
 return [out,rest];
};
/** How far each window is from the edited one through the rules (the edited window is 0). */
const distances=(rules,root)=>{
 const dist=new Map(root===undefined?[]:[[root,0]]);
 for(let queue=[...dist.keys()];queue.length;){
  const next=[];
  for(const id of queue)for(const rule of rules)if(rule.windows.includes(id))for(const w of rule.windows)if(!dist.has(w)){dist.set(w,dist.get(id)+1);next.push(w);}
  queue=next;
 }
 return dist;
};
/** What an edit did, field by field. `requested`: the window and fields the command named, accepted as asked. `adjusted`: the same window, a value that is not what was asked (or a field it did not name, such as the anchored edge of a resize). `indirect`: another window a rule moved.
 *  Each changed field says what stands behind it, and only what actually changed it in this command: `because` is the rules that moved it (a rule counts when it can set the field and ties the window to one nearer the edit, so the rule that merely passed a change along, or one about an unrelated link, is not named), `couldSet` the other rules that can set that field but did not, `limits` the window's native limits that are *at work* (the value sits on the limit, or was rounded to an increment), `otherLimits` the rest.
 *  `result` is the manager's result for the command (or a preview), `command` the command, `state` the state after (for the links and limits; defaults to `result.state`). Window Algebra 0.3.0's provenance sharpens it: `result.policies` says whether the links ran for the command and which windows they moved (`companions`), and `settled` (the policy context's `ctx.settled`, `{ id: { changedBy } }`) names who moved a value away from what was asked. */
export const explainEdit=({command,result,state,settled}={})=>{
 if(!result||typeof result!=='object')throw new TypeError('explainEdit needs { command, result }');
 const after=state??result.state,links=after?readLinks(after).links:[];
 const target=typeof command?.id==='string'?command.id:undefined;
 const asked=new Set(GEOMETRY.filter(k=>command&&Object.hasOwn(command,k)));
 const rules=links.filter(l=>l.enabled!==false).flatMap(linkRules);
 const dist=distances(rules,target);
 const policies=result.policies,ran=policies===undefined||(policies.effective??[]).some(p=>p.name===POLICY_NAME);
 const moved=policies?.companions===undefined?null:new Set([...policies.companions,...(target===undefined?[]:[target])]);
 const fields=[];
 for(const edit of result.edits??[]){
  if(!GEOMETRY.includes(edit.field))continue;
  const own=edit.id===target;
  const status=!own?'indirect':asked.has(edit.field)&&edit.requested===edit.accepted?'requested':'adjusted';
  let because=[],couldSet=[],limits=[],otherLimits=[];
  if(status!=='requested'){
   const candidates=traceField(links,edit.id,edit.field);
   const here=dist.get(edit.id);
   const prov=settled?.[edit.id];
   const byLinks=ran&&(moved===null||moved.has(edit.id))&&(prov===undefined||[...(prov.changedBy??[]),...(prov.askedBy??[])].includes(POLICY_NAME));
   because=byLinks?candidates.filter(rule=>rule.windows.some(w=>w!==edit.id&&dist.has(w)&&(own||dist.get(w)<here))):[];
   couldSet=candidates.filter(rule=>!because.includes(rule));
   if(after){[limits,otherLimits]=bindingLimits(after.windows?.[edit.id]?.constraints,edit.field,edit.requested,edit.accepted).map(list=>list.map(([limit,value])=>({kind:'native-limit',window:edit.id,limit,value})));}
  }
  fields.push({window:edit.id,field:edit.field,requested:edit.requested,accepted:edit.accepted,status,because,couldSet,limits,otherLimits});
 }
 const ids=status=>[...new Set(fields.filter(f=>f.status===status).map(f=>f.window))];
 const named=[...new Map(fields.flatMap(f=>f.because).map(r=>[r.id,r])).values()];
 return Object.freeze({ok:result.ok!==false,window:target,fields:Object.freeze(fields),requested:ids('requested'),adjusted:ids('adjusted'),indirect:ids('indirect'),rules:Object.freeze(named)});
};
const normalize=refusal=>{
 const detail=refusal?.detail??{};
 return {reason:detail.reason??refusal?.reason,links:[...new Set(refusal?.links??detail.links??[])],blockedBy:refusal?.blockedBy??detail.blockedBy??[],message:refusal?.message??detail.message};
};
/** The ways out of a refusal the links caused: always cancel, undo and a one-gesture bypass; and, for each link involved, turning it off, removing it, or (when its gap is what blocks) closing the gap. Plain data; `applyRecovery` runs one. */
export const recoveryFor=refusal=>{
 const {links,blockedBy}=normalize(refusal);
 const actions=[{id:'cancel',action:'cancel',label:'Cancel: leave everything as it is'},{id:'undo',action:'undo',label:'Undo the last change'}];
 if(links.length)actions.push({id:'bypass-next',action:'bypass-next',label:'Move it anyway: ignore the links for the next gesture'});
 for(const link of links){
  if(blockedBy.some(b=>b.kind==='link-gap'&&b.link===link))actions.push({id:`close-gap:${link}`,action:'set-gap',link,patch:{gap:0},label:`Close the gap of ${link}`});
  actions.push({id:`disable:${link}`,action:'disable-link',link,label:`Turn ${link} off (keep it, re-enable later)`});
  actions.push({id:`remove:${link}`,action:'remove-link',link,label:`Remove ${link}`});
 }
 return Object.freeze(actions.map(Object.freeze));
};
/** Run one recovery action against the manager and connection. Each is one undo step except cancel and bypass. */
export const applyRecovery=({wm,connection},action)=>{
 if(!action||typeof action.action!=='string')return failure('invalid-input','A recovery action is { action, ... }');
 switch(action.action){
  case 'cancel':return {ok:true,outcome:'unchanged',edits:[]};
  case 'undo':{if(!wm.canUndo)return failure('nothing-to-undo','There is nothing to undo');const out=wm.undo();return out.ok===false?fromManager(out,'rejected'):{ok:true,outcome:'applied',edits:[]};}
  case 'bypass-next':connection.bypass.next();return {ok:true,outcome:'applied',edits:[]};
  case 'disable-link':return connection.disable(action.link);
  case 'remove-link':return connection.remove(action.link);
  case 'set-gap':return connection.update(action.link,action.patch);
  default:return failure('invalid-input',`Unknown recovery action ${JSON.stringify(action.action)}`);
 }
};
/** What to draw for every link of the workspace: the rectangles, the edges between them, the distances and the group outlines, in placement (logical) coordinates. `connection` supplies each link's live status. */
export const describeLinks=(wm,connection)=>{
 const st=wm.getState();
 const views=connection.links;
 const links=views.map(view=>{
  const ids=involved(view).filter(id=>Object.hasOwn(st.windows,id)),rects=Object.fromEntries(ids.map(id=>[id,rectOf(st.windows[id].placement)]));
  const complete=involved(view).every(id=>rects[id]);
  const record={id:view.id,enabled:view.enabled,status:view.status,members:view.members.map(m=>m.id),axis:view.axis,order:view.order,gap:view.gap,size:view.size,align:view.align,...(view.span?{span:[...view.span]}:{})};
  const rules=linkRules(record);
  const distances=[],guides=[];
  if(complete){
   const [pos,len]=AFTER[record.axis],[cpos,clen]=AFTER[record.axis==='x'?'y':'x'];
   for(let i=0;i<record.members.length-1;i+=1){
    const a=rects[record.members[i]],b=rects[record.members[i+1]];
    const from=a[pos]+a[len],to=b[pos];
    const lo=Math.max(a[cpos],b[cpos]),hi=Math.min(a[cpos]+a[clen],b[cpos]+b[clen]);
    const mid=hi>lo?(lo+hi)/2:(a[cpos]+a[clen]/2+b[cpos]+b[clen]/2)/2;
    const value=round(to-from);
    distances.push({between:[record.members[i],record.members[i+1]],value,expected:record.gap,holds:Math.abs(value-record.gap)<1e-6,
     a:record.axis==='x'?{x:from,y:mid}:{x:mid,y:from},b:record.axis==='x'?{x:to,y:mid}:{x:mid,y:to},label:`${value} px`});
   }
   const all=record.members.map(id=>rects[id]),box=union(all);
   const at=record.align==='start'?Math.min(...all.map(r=>r[cpos])):record.align==='end'?Math.max(...all.map(r=>r[cpos]+r[clen])):Math.min(...all.map(r=>r[cpos]+r[clen]/2));
   guides.push({axis:record.axis==='x'?'y':'x',at,from:box[pos],to:box[pos]+box[len],align:record.align,label:`${record.align} edges`});
  }
  return Object.freeze({...record,rules,rects,distances,guides,outline:complete?union(ids.map(id=>rects[id])):null,complete});
 });
 const groups=[],seen=new Set();
 for(const link of links){
  if(seen.has(link.id))continue;
  const members=[],group=[];
  for(let grew=true;grew;){
   grew=false;
   for(const other of links)if(!seen.has(other.id)&&(!group.length||involved(other).some(id=>members.includes(id)))){
    seen.add(other.id);group.push(other.id);grew=true;
    for(const id of involved(other))if(!members.includes(id))members.push(id);
   }
  }
  const rects=members.filter(id=>Object.hasOwn(st.windows,id)).map(id=>rectOf(st.windows[id].placement));
  groups.push({id:`group:${group[0]}`,links:group,members,outline:rects.length===members.length?union(rects):null});
 }
 return Object.freeze({links:Object.freeze(links),groups:Object.freeze(groups),direction:st.config?.direction==='rtl'?'rtl':'ltr'});
};
const rectAnnotation=(kind,rect,extra)=>({kind,rect:{...rect},logical:true,...extra});
/** The overlay annotations for a scene: every link's group outline and distances; the selected link also gets its alignment guide, a handle on its gap and its rules' windows. Ids are stable (`link:<id>:...`), so showing again updates in place. */
export const linkAnnotations=(scene,{selected}={})=>{
 const out=[];
 for(const link of scene.links){
  const on=link.id===selected,windows=Object.keys(link.rects);
  if(link.outline)out.push(rectAnnotation('outline',link.outline,{id:`link:${link.id}:outline`,windows,label:`${link.id}${link.enabled?'':' (off)'}${on?' (selected)':''}`}));
  if(!link.enabled||link.status.state==='suspended')continue;
  link.distances.forEach((d,i)=>out.push({kind:'distance',id:`link:${link.id}:gap:${i}`,windows,a:d.a,b:d.b,logical:true,label:d.holds?d.label:`${d.label} (should be ${d.expected})`}));
  if(on)for(const g of link.guides)out.push({kind:'guide',id:`link:${link.id}:guide`,windows,axis:g.axis,at:g.at,from:g.from,to:g.to,logical:true,label:g.label});
 }
 return out;
};
/** Draw links with Window Algebra's overlay (`createOverlay({ root, wm })`). It follows the manager: every change redraws the marks, selection and previews included, and everything is removed by `clear()` and `dispose()`.
 *  With `snap` (from `createSnap`) the candidate of a persistent snap is drawn before release, in a session that a cancel or a commit clears; an invalid proposal is drawn hatched with the reason as text.
 *  Marks are decoration (no pointer events, no focus). The only interactive mark is the gap handle of the selected link (`gapHandle`, default true), which has an accessible label and the arrow keys. */
export const createLinkOverlay=(overlay,{wm,connection,snap,gapHandle=true,onSelect,onPreview}={})=>{
 if(!overlay||typeof overlay.show!=='function'||typeof overlay.session!=='function')throw new TypeError('createLinkOverlay needs a Window Algebra overlay (createOverlay)');
 if(!wm||!connection)throw new TypeError('createLinkOverlay needs { wm, connection }');
 let closed=false,selected=null,preview=null,session=null,highlighted=[],traced=null;
 const shown=new Set();
 const listeners=new Set();
 const clearSession=()=>{if(session){try{session.cancel();}catch{}session=null;}};
 const draw=()=>{
  if(closed)return;
  const scene=describeLinks(wm,connection);
  const list=linkAnnotations(scene,{selected});
  const keep=new Set(list.map(a=>a.id));
  const link=selected&&scene.links.find(l=>l.id===selected);
  if(gapHandle&&link&&link.enabled&&link.status.state==='active'&&link.distances.length){
   const d=link.distances[0],id=`link:${link.id}:handle`;
   keep.add(id);list.push(handle(link,d,id));
  }
  for(const a of list)overlay.show(a);
  for(const id of [...shown])if(!keep.has(id)&&!id.startsWith('trace:')){overlay.remove(id);shown.delete(id);}
  for(const a of list)shown.add(a.id);
  drawTrace();
  for(const l of [...listeners])l({selected});
 };
 /** The marks of the current trace, where the windows are now: they follow every change, and are gone when what they explain is. */
 const drawTrace=()=>{
  const rules=traced===null?[]:typeof traced==='string'?describeLinks(wm,connection).links.flatMap(l=>l.rules).filter(r=>r.id===traced):traceField(wm.getState(),traced.window,traced.field);
  const st=wm.getState(),ids=[...new Set(rules.flatMap(affectedBy))].filter(id=>Object.hasOwn(st.windows,id));
  const want=new Set(ids.map(id=>`trace:${id}`));
  for(const key of highlighted)if(!want.has(key)&&shown.has(key)){overlay.remove(key);shown.delete(key);}
  for(const id of ids){const key=`trace:${id}`;overlay.show({kind:'outline',id:key,rect:rectOf(st.windows[id].placement),logical:true,windows:[id],label:`${id}: ${rules.map(r=>r.text).join('; ')}`});shown.add(key);}
  highlighted=[...want];
  if(!rules.length)traced=null;
  return rules;
 };
 const handle=(link,d,id)=>{
  const x=link.axis==='x',mid={x:(d.a.x+d.b.x)/2,y:(d.a.y+d.b.y)/2};
  let start=link.gap;
  const sign=()=>x&&wm.getState().config?.direction==='rtl'?-1:1;
  return {kind:'handle',id,windows:link.members,point:mid,logical:true,step:1,bigStep:10,label:`Adjust the gap of ${link.id}: ${link.gap} px. Arrow keys change it, Enter keeps it, Escape cancels.`,
   onDrag({phase,dx,dy}){
    if(phase==='start'){start=connection.links.find(l=>l.id===link.id)?.gap??link.gap;return;}
    if(phase==='cancel'){clearSession();return;}
    const gap=Math.max(0,round(start+(x?dx*sign():dy)));
    if(phase==='move'){
     clearSession();
     const out=connection.update(link.id,{gap},{dryRun:true});
     session=overlay.session('gap');
     drawProposal(session,out,`gap ${gap} px`);
     return;
    }
    if(phase==='end'){
     clearSession();
     const out=connection.update(link.id,{gap},{name:'Adjust gap'});
     if(typeof onPreview==='function')onPreview({kind:'gap',result:out});
    }
   }};
 };
 const drawProposal=(into,out,note)=>{
  if(out.ok){
   for(const move of out.moved??[])into.show({kind:'preview',id:`move:${move.id}`,rect:move.to,logical:true,windows:[move.id],label:`${move.id} would go here${note?` (${note})`:''}`});
   if(!(out.moved??[]).length)into.show({kind:'preview',id:'note',rect:{x:0,y:0,width:0,height:0},label:note});
  }else{
   const blocked=(out.detail?.blockedBy??[]);
   const windows=[...new Set(blocked.map(b=>b.window).filter(Boolean))];
   const st=wm.getState();
   const targets=windows.length?windows:[...new Set((out.detail?.links??[]).flatMap(id=>{const l=readLinks(st).links.find(x=>x.id===id);return l?involved(l):[];}))];
   (targets.length?targets:[]).forEach((id,i)=>{if(st.windows[id])into.show({kind:'invalid',id:`invalid:${id}`,rect:rectOf(st.windows[id].placement),logical:true,windows:[id],label:i===0?`Not possible: ${out.message}`:'Not possible'});});
  }
 };
 const unsubscribe=wm.subscribe(()=>draw());
 const unsnap=snap?snap.subscribe(state=>{
  if(closed)return;
  clearSession();
  const p=state.preview;
  if(!state.active||state.phase!=='previewing'||!p)return;
  session=overlay.session('snap');
  if(p.ok){
   for(const move of p.moves)session.show({kind:'preview',id:`snap:${move.id}`,rect:move.to,logical:true,windows:[move.id],label:`${move.id}: ${p.candidate.kind==='edge'?'flush':`${p.candidate.gap} px gap`} to ${p.candidate.target}, ${p.candidate.align} aligned`});
   if(!p.moves.length)session.show({kind:'preview',id:`snap:${state.window}`,rect:p.candidate.rect,logical:true,windows:[state.window],label:`Keeps ${p.candidate.target} ${p.candidate.kind==='edge'?'flush':`${p.candidate.gap} px apart`}`});
  }else{
   const st=wm.getState();
   session.show({kind:'invalid',id:`snap:${state.window}`,rect:p.candidate.rect,logical:true,windows:[state.window],label:`Not possible: ${p.failure.message}`});
  }
  if(typeof onPreview==='function')onPreview({kind:'snap',state});
 }):null;
 draw();
 const api={
  get closed(){return closed;},
  get selected(){return selected;},
  /** Select a link by id (or `null`): its rules' windows are outlined, and its alignment guide and gap handle appear. */
  select(id){
   if(closed)return false;
   if(id!==null&&!connection.link(id))return false;
   selected=id;api.untrace();draw();
   if(typeof onSelect==='function')onSelect(id);
   return true;
  },
  /** Outline every window a rule involves (an id from `linkRules`), or the rules that explain `window`'s `field`; replaces the earlier trace. */
  trace(target){
   if(closed)return [];
   traced=target;
   return drawTrace();
  },
  untrace(){traced=null;drawTrace();},
  /** Draw a candidate that is not from the snap controller, e.g. a link being edited in the inspector: `result` is a dry-run result of `connection.add/update`. */
  propose(result,note){
   if(closed)return;
   clearSession();session=overlay.session('proposal');drawProposal(session,result,note);
  },
  /** A cancel: remove what `propose` drew, and the trace. */
  cancel(){clearSession();api.untrace();},
  refresh(){draw();},
  clear(){api.untrace();clearSession();for(const id of [...shown]){overlay.remove(id);}shown.clear();},
  dispose(){
   if(closed)return;
   api.clear();closed=true;unsubscribe();unsnap?.();listeners.clear();
  },
  [Symbol.dispose](){api.dispose();},
 };
 return api;
};
