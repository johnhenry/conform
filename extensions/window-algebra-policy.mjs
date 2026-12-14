// The geometry policies (constrain#1, #7). Window Algebra's `createWindowManager({ policies })` runs every floating move,
// resize and snap through them; nothing overrides a command handler.
//
//  * `constrain/links` is a preference: weight 1 by default, so a host policy that is heavier or listed first wins a tie, and
//    `bypass: true`, `bypass: ['constrain/links']` or `bypass: ['link:<id>']` skips it for one command. It answers for the edited
//    window (the nearest placement every link and native limit allows, anchored by the gesture) and names the others as companions.
//  * `constrain/links:integrity` is a requirement: whatever else decided, a placement that no link can live with is refused whole
//    (`policy-violation`, `detail.reason: 'link-infeasible'`, `detail.blockedBy`). It stands aside exactly when the preference does.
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
/** Build the two policies over one stage control. */
export const createPolicies=(stage,{weight=1,contain=true}={})=>{
 const scene=(ctx)=>ctx.kind==='detach'?null:sceneOf(ctx.state,ctx.id,ctx.command,stage,{contain});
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
   return Object.keys(answer).length?answer:null;
  },
  companions(rect,ctx){
   const s=scene(ctx);if(!usable(s))return null;
   const mine=full(ctx.window.placement,rect);
   const out=solve(s.component,ctx.state,s.region,{pin:{[ctx.id]:mine}});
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
 };
 const integrity={
  name:INTEGRITY_NAME,kind:'requirement',
  applies:ctx=>Boolean(usable(scene(ctx))),
  check(rect,ctx){
   const s=scene(ctx);if(!usable(s))return true;
   const mine=full(ctx.window.placement,rect);
   const out=solve(s.component,ctx.state,s.region,{pin:{[ctx.id]:mine}});
   if(out.ok)return true;
   return {ok:false,reason:out.failure.reason==='infeasible'?'link-infeasible':`link-${out.failure.reason}`,detail:{window:ctx.id,links:s.component.links.map(l=>l.id),blockedBy:out.blockedBy,message:out.failure.message??sentence(out.blockedBy)}};
  },
 };
 return Object.freeze([Object.freeze(preference),Object.freeze(integrity)]);
};
export {sameRect};
