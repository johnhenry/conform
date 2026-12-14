// Link records for the Window Algebra adapter (constrain#1, #4, #6).
//
// A link is data: an ordered list of window IDs plus how they relate. It lives in the manager's own state, as one inert
// carrier rule per link in `config.rules`, so it is saved, restored, undone, redone, replayed and cloned with the
// workspace and can never drift from it. Nothing here imports Window Algebra; it reads the plain state objects.
export const LINK_VERSION=1;
export const POLICY_NAME='constrain/links';
export const INTEGRITY_NAME='constrain/links:integrity';
export const RULE_PREFIX='constrain/link:';
export const APP_PREFIX='@johnhenry/constrain/window-algebra:';
export const MIN_MEMBERS=2;
export const MAX_MEMBERS=16;
/** The most windows one component (links joined by shared members) may hold: it is solved as one layout. */
export const MAX_COMPONENT=6;
export const MAX_ID_LENGTH=96;
export const MIN_SIZE=1e-3;
const AXES=['x','y'],ORDERS=['logical','physical'],SIZES=['width','height','both','none'],ALIGNS=['start','center','end'];
const KEYS=['v','members','axis','order','gap','size','align'];
const CATEGORY={'invalid-input':'invalid','malformed':'invalid','unsupported-version':'invalid','future-version':'invalid',
 'unknown-target':'missing','foreign-reference':'missing','unknown-link':'missing',
 'duplicate-link':'conflict','infeasible':'conflict','limit-exceeded':'conflict','disposed':'conflict','stage-unavailable':'conflict',
 'restore-failed':'failed','solver-threw':'failed'};
export const categoryOf=reason=>CATEGORY[reason]??'failed';
/** A rejected result in the shared contract: `ok`, `outcome`, `reason`, `category`, optional `detail` and `message`. */
export const failure=(reason,message,detail,extra)=>({ok:false,outcome:'rejected',reason,category:categoryOf(reason),message,...(detail===undefined?{}:{detail}),...extra});
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const validId=id=>typeof id==='string'&&id.length>0&&id.length<=MAX_ID_LENGTH&&!(id in Object.prototype)&&![...id].some(ch=>ch.charCodeAt(0)<32);
export const validLinkId=validId;
const freeze=link=>Object.freeze({...link,members:Object.freeze([...link.members])});
/** Validate plain link data (window IDs, not references). Unknown keys are rejected, never dropped. */
export const checkLink=(raw,{enabled=true}={})=>{
 const bad=(message,detail)=>failure('invalid-input',message,detail);
 if(!isObject(raw))return bad('A link is an object');
 for(const key of Object.keys(raw))if(!['id','members','axis','order','gap','size','align','enabled'].includes(key))return bad(`Unknown link option ${JSON.stringify(key)}`,{option:key});
 if(!validId(raw.id))return bad(`A link needs a string id of 1 to ${MAX_ID_LENGTH} characters`,{option:'id'});
 const {members}=raw;
 if(!Array.isArray(members)||members.length<MIN_MEMBERS||members.length>MAX_MEMBERS)return bad(`A link joins ${MIN_MEMBERS} to ${MAX_MEMBERS} windows`,{option:'members'});
 if(!members.every(validId))return bad('Members are window ID strings',{option:'members'});
 if(new Set(members).size!==members.length)return bad('A window can be a member of one link only once',{option:'members'});
 const axis=raw.axis??'x',order=raw.order??'logical',gap=raw.gap??0,size=raw.size??'width',align=raw.align??'start';
 if(!AXES.includes(axis))return bad('axis is "x" or "y"',{option:'axis'});
 if(!ORDERS.includes(order))return bad('order is "logical" or "physical"',{option:'order'});
 if(!finite(gap)||gap<0)return bad('gap is a finite number of at least 0 (never a CSS length)',{option:'gap'});
 if(!SIZES.includes(size))return bad('size is "width", "height", "both" or "none"',{option:'size'});
 if(!ALIGNS.includes(align))return bad('align is "start", "center" or "end"',{option:'align'});
 const flag=raw.enabled===undefined?enabled:raw.enabled;
 if(typeof flag!=='boolean')return bad('enabled is a boolean',{option:'enabled'});
 return {ok:true,link:freeze({id:raw.id,members,axis,order,gap,size,align,enabled:flag})};
};
const payload=link=>JSON.stringify({v:LINK_VERSION,members:link.members,axis:link.axis,order:link.order,gap:link.gap,size:link.size,align:link.align});
/** The rule that carries a link in `config.rules`. It acts on nothing: its `match` is no window's `app`, and it sets nothing. */
export const carrier=link=>({id:RULE_PREFIX+link.id,...(link.enabled?{}:{enabled:false}),match:{app:APP_PREFIX+payload(link)}});
/** Read one stored rule: `null` when it is not a link carrier, a link, or a problem (`malformed`, `unsupported-version`, `future-version`). */
export const decode=rule=>{
 if(!isObject(rule)||typeof rule.id!=='string'||!rule.id.startsWith(RULE_PREFIX))return null;
 const app=rule.match?.app,id=rule.id.slice(RULE_PREFIX.length);
 const problem=(reason,message,extra)=>({ok:false,reason,category:categoryOf(reason),message,id,rule:rule.id,...extra});
 if(typeof app!=='string'||!app.startsWith(APP_PREFIX))return problem('malformed','A link carrier rule has no link payload');
 let data;
 try{data=JSON.parse(app.slice(APP_PREFIX.length));}catch{return problem('malformed','The link payload is not JSON');}
 if(!isObject(data)||!Number.isInteger(data.v))return problem('malformed','The link payload has no version');
 if(data.v<1)return problem('unsupported-version',`Link payload version ${data.v} is older than any readable version`,{version:data.v});
 if(data.v>LINK_VERSION)return problem('future-version',`Link payload version ${data.v} was saved by a newer release (this one reads ${LINK_VERSION})`,{version:data.v});
 if(Object.keys(data).some(key=>!KEYS.includes(key)))return problem('malformed','The link payload has unknown fields');
 const {v:_version,...fields}=data;
 const checked=checkLink({id,...fields,enabled:rule.enabled!==false});
 if(!checked.ok)return problem('malformed',checked.message,{option:checked.detail?.option});
 return {ok:true,link:checked.link};
};
const cache=new WeakMap();
/** Every link and every unreadable carrier in a manager state, in rule order. Cached per rule list (a state is immutable). */
export const readLinks=state=>{
 const rules=state?.config?.rules;
 if(!Array.isArray(rules))return {links:[],problems:[]};
 let hit=cache.get(rules);
 if(!hit){
  const links=[],problems=[];
  for(const rule of rules){const item=decode(rule);if(item?.ok)links.push(item.link);else if(item)problems.push(Object.freeze(item));}
  hit={links:Object.freeze(links),problems:Object.freeze(problems)};
  cache.set(rules,hit);
 }
 return hit;
};
const tiledBase=(state,win)=>win.workspace!==null&&win.sticky!==true&&state.workspaces?.[win.workspace]?.layout?.type!=='floating'&&win.role==='window'&&win.mode==='tiled'&&win.status!=='maximized';
/** Why a window cannot take part in a link right now, or `null`. Linking is suspended, never an error, for these. */
export const ineligibleReason=(state,id)=>{
 const win=Object.hasOwn(state.windows??{},id)?state.windows[id]:undefined;
 if(!win)return 'unknown-window';
 if(win.role!=='window')return 'not-a-window';
 if(win.workspace===null)return 'scratchpad';
 if(win.status!=='normal')return win.status;
 if(tiledBase(state,win))return 'tiled';
 const p=win.placement;
 if(!p||![p.x,p.y,p.width,p.height].every(finite))return 'unresolved-placement';
 if(p.width<MIN_SIZE||p.height<MIN_SIZE)return 'degenerate-size';
 const c=win.constraints??{};
 if((c.widthIncrement||c.heightIncrement)&&c.aspectRatio!==undefined)return 'conflicting-limits';
 return null;
};
/** The reasons a link is suspended: one per ineligible window, and one when the members are on different workspaces. Empty when it can act. */
export const suspensions=(state,link)=>{
 const out=[];
 for(const id of link.members){const reason=ineligibleReason(state,id);if(reason)out.push({window:id,reason});}
 if(!out.length){
  const first=state.windows[link.members[0]].workspace;
  for(const id of link.members)if(state.windows[id].workspace!==first)out.push({window:id,reason:'different-workspaces'});
 }
 return out;
};
/** Enabled links that can act now. */
export const activeLinks=(state,{skip}={})=>readLinks(state).links.filter(link=>link.enabled&&!skip?.has(link.id)&&suspensions(state,link).length===0);
/** The links joined to `id` through shared members (the transitive closure), and the member IDs in first-seen order. `null` when `id` is in none. */
export const componentOf=(links,id)=>{
 const members=[id],chosen=new Set();
 for(let grew=true;grew;){
  grew=false;
  for(const link of links)if(!chosen.has(link)&&link.members.some(m=>members.includes(m))){
   chosen.add(link);grew=true;
   for(const m of link.members)if(!members.includes(m))members.push(m);
  }
 }
 if(!chosen.size)return null;
 const ordered=links.filter(link=>chosen.has(link));
 const seen=[];
 for(const link of ordered)for(const m of link.members)if(!seen.includes(m))seen.push(m);
 return {links:ordered,members:seen};
};
/** The link IDs a command's `bypass` skips: `'all'` when it names the preference (`constrain/links`), else the set named as `link:<id>`.
 * `bypass: true` and a name that is not ours (the integrity requirement included) never turn linking off: a requirement is not bypassed in general. */
export const bypassOf=command=>{
 const bypass=command?.bypass;
 if(!Array.isArray(bypass))return new Set();
 if(bypass.includes(POLICY_NAME))return 'all';
 return new Set(bypass.filter(name=>typeof name==='string'&&name.startsWith('link:')).map(name=>name.slice(5)));
};
/** `null`, or a `limit-exceeded` rejection when a component of `links` holds more windows than the cap. `only` limits the check to the component of one window. */
export const overCap=(links,only)=>{
 const seen=new Set();
 for(const link of links){
  if(seen.has(link.id))continue;
  const comp=componentOf(links,only??link.members[0]);
  if(!comp)continue;
  comp.links.forEach(l=>seen.add(l.id));
  if(comp.members.length>MAX_COMPONENT)return failure('limit-exceeded',`Linked windows form a group of ${comp.members.length}; a group holds at most ${MAX_COMPONENT}`,{members:comp.members.length,limit:MAX_COMPONENT,links:comp.links.map(l=>l.id)});
  if(only!==undefined)break;
 }
 return null;
};
