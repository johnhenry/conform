// The geometry policies (constrain#1, #7). Window Algebra's `createWindowManager({ policies })` runs every floating move,
// resize and snap through them; nothing overrides a command handler.
//
//  * `constrain/links` is a preference: weight 1 by default, so a host policy that is heavier or listed first wins a tie. It answers
//    for the edited window only: the nearest placement every link and native limit allows, anchored by the gesture.
//  * `constrain/links:integrity` is a requirement: whatever else decided, it names the other members as companions (what the links
//    want of them for the edited window's final place) and refuses the whole command when no placement works or when a companion
//    would not end up where the links put it (`policy-violation`, `detail.reason: 'link-infeasible'` or `'link-broken'`,
//    `detail.blockedBy`). A requirement is not bypassed in general: `bypass: true` skips the preference, not the links. Only the
//    explicit names bypass linking: `bypass: ['constrain/links']` (every link) or `bypass: ['link:<id>']` (that link, which the
//    integrity check then leaves out too).
// One joint solve serves a whole command: the preference's answer is remembered for the requirement's companions and checks.
// Both read the links from the state they are handed, so they are pure and a replay lands on the same state.
import {POLICY_NAME,INTEGRITY_NAME,activeLinks,componentOf,bypassOf} from './window-algebra-links.mjs';
import {solve,sameRect,preserveFor,sentence,EPSILON} from './window-algebra-solve.mjs';
const FIELDS=['x','y','width','height'];
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const full=(placement,rect)=>({...Object.fromEntries(FIELDS.map(k=>[k,placement[k]])),...Object.fromEntries(FIELDS.filter(k=>finite(rect?.[k])).map(k=>[k,rect[k]]))});
/** The component an edit of `id` belongs to and the region it lives in, or why linking stands aside (`{ reason }`), or `null` for no link. */
export const sceneOf=(state,id,command,stage,{contain=true}={})=>{
 const skip=bypassOf(command);
 if(skip==='all')return {reason:'bypassed'};
 const component=componentOf(activeLinks(state,{skip}),id);
 if(!component)return null;
 const direction=state.config?.direction==='rtl'?'rtl':'ltr';
 const unbounded=state.config?.bounds==='none'||!contain;
 let region=null;
 if(!unbounded){
  const read=stage.read(direction);
  if(!read.ok)return {reason:read.reason,detail:read.detail};
  region=read.rect;
 }
 return {component:{...component,direction},region};
};
const usable=scene=>scene&&scene.component;
// What is stored and what the solver answered agree to a ten-thousandth of a unit.
const near=(a,b)=>FIELDS.every(k=>Math.abs(a[k]-b[k])<=1e-4);
/** Build the two policies over one stage control. */
export const createPolicies=(stage,{weight=1,contain=true}={})=>{
 // What one command has been asked already: scenes (per window) and joint solutions (per edited window). Keyed by the command
 // the manager hands every hook (one object per run), never by the state: the stage is read from outside the state.
 const memory=new WeakMap();
 const of=ctx=>{let m=memory.get(ctx.command);if(!m){m={scenes:new Map(),roots:new Map()};memory.set(ctx.command,m);}return m;};
 const scene=ctx=>{
  if(ctx.kind==='detach')return null;
  const m=of(ctx),key=ctx.id;
  if(!m.scenes.has(key))m.scenes.set(key,sceneOf(ctx.state,ctx.id,ctx.command,stage,{contain}));
  return m.scenes.get(key);
 };
 /** The joint solution for the window `ctx.id` placed at `rect` (every field), solved once and shared. */
 const joint=(s,ctx,rect)=>{
  const root=ctx.id,known=of(ctx).roots.get(root);
  if(known&&sameRect(known.rect,rect))return known.out;
  const out=solve(s.component,ctx.state,s.region,{pin:{[root]:rect}});
  of(ctx).roots.set(root,{rect:{...rect},out});
  return out;
 };
 const refusal=(ctx,s,out)=>({ok:false,reason:out.failure.reason==='infeasible'?'link-infeasible':`link-${out.failure.reason}`,detail:{window:ctx.id,links:s.component.links.map(l=>l.id),blockedBy:out.blockedBy,message:out.failure.message??sentence(out.blockedBy)}});
 const preference={
  name:POLICY_NAME,kind:'preference',weight,
  applies:ctx=>Boolean(usable(scene(ctx))),
  prefer(rect,ctx){
   const s=scene(ctx);if(!usable(s))return null;
   const current=full(ctx.window.placement,rect);
   // What was asked is the edit; what was not asked is kept (preserve), so a move of x does not drag y along.
   const asked=FIELDS.filter(k=>finite(ctx.command[k])&&(ctx.kind!=='move'||k==='x'||k==='y'));
   const patch=Object.fromEntries(asked.map(k=>[k,current[k]]));
   const keep=new Set(preserveFor(ctx.kind,ctx.intent));
   for(const k of FIELDS)if(!asked.includes(k))keep.add({x:'left',y:'top',width:'width',height:'height'}[k]);
   // A move cannot change size (the manager ignores it), so the size is required here, not preferred.
   const out=solve(s.component,ctx.state,s.region,{edit:{id:ctx.id,patch,preserve:[...keep]},...(ctx.kind==='move'?{pin:{[ctx.id]:{width:current.width,height:current.height}}}:{})});
   // When no placement works the integrity requirement says so with the reasons; the preference has nothing to offer.
   if(!out.ok)return null;
   const mine=out.rects[ctx.id],answer={};
   for(const key of ctx.kind==='move'?['x','y']:FIELDS)if(Math.abs(mine[key]-current[key])>EPSILON)answer[key]=mine[key];
   // The solution with the edited window at the place it answered is this very solution: the requirement reuses it.
   of(ctx).roots.set(ctx.id,{rect:{...current,...answer},out:{ok:true,rects:out.rects}});
   return Object.keys(answer).length?answer:null;
  },
 };
 const integrity={
  name:INTEGRITY_NAME,kind:'requirement',
  applies:ctx=>Boolean(usable(scene(ctx))),
  // What the links want of the other members for the edited window's final place. It lives here, not on the preference, so
  // that skipping the preference (`bypass: true`) never leaves the others behind.
  companions(rect,ctx){
   const s=scene(ctx);if(!usable(s))return null;
   const out=joint(s,ctx,full(ctx.window.placement,rect));
   if(!out.ok)return null;
   const answer={};
   for(const id of s.component.members){
    if(id===ctx.id)continue;
    const now=ctx.state.windows[id].placement,next=out.rects[id],patch={};
    for(const key of FIELDS)if(Math.abs(next[key]-now[key])>EPSILON)patch[key]=next[key];
    if(Object.keys(patch).length)answer[id]=patch;
   }
   return Object.keys(answer).length?answer:null;
  },
  // The edited window: when no placement works at all, say what blocks. The joint verdict is `checkAll`.
  check(rect,ctx){
   if(ctx.companion)return true;
   const s=scene(ctx);if(!usable(s))return true;
   const out=joint(s,ctx,full(ctx.window.placement,rect));
   return out.ok?true:refusal(ctx,s,out);
  },
  // Once per command, over what will be stored: every member of the group must be exactly where the joint solution for the
  // edited window's final place puts it. A host requirement that clamps a companion (or a size limit the solver did not
  // know) breaks the link, so the whole command is refused rather than committed with a link silently broken.
  checkAll(ctx){
   // Only for the edits the links answer: a pointer, keyboard or programmatic move, resize or snap. A change of a member's size
   // limits is repaired by the connection in the same undo step, and a put-back (cancel, restore) goes back to a layout that held.
   if(ctx.kind==='other'||ctx.root===undefined)return true;
   const phase=ctx.command?.intent?.phase;
   if(phase==='cancel'||phase==='restore')return true;
   const s=scene({...ctx,id:ctx.root});if(!usable(s))return true;
   const rootRect=ctx.proposal[ctx.root];
   if(!rootRect)return true;
   const out=joint(s,{...ctx,id:ctx.root},full(ctx.state.windows[ctx.root].placement,rootRect));
   if(!out.ok)return refusal({...ctx,id:ctx.root},s,out);
   const broken=[];
   for(const id of s.component.members){
    const proposed=full(ctx.state.windows[id].placement,ctx.proposal[id]??ctx.state.windows[id].placement),expected=out.rects[id];
    if(near(proposed,expected))continue;
    // Who kept it from where the links put it: the policies Window Algebra says changed it (or its own size limits).
    const by=ctx.settled?.[id]?.changedBy??[];
    const policies=by.filter(name=>name!=='size-limits');
    broken.push(!policies.length&&by.includes('size-limits')?{kind:'native-limit',window:id,limit:'size-limits',expected:{...expected},proposed}:{kind:'host-policy',window:id,expected:{...expected},proposed,policies});
   }
   if(!broken.length)return true;
   return {ok:false,reason:'link-broken',detail:{window:ctx.root,links:s.component.links.map(l=>l.id),blockedBy:broken,message:sentence(broken)}};
  },
 };
 return Object.freeze([Object.freeze(preference),Object.freeze(integrity)]);
};
export {sameRect};
