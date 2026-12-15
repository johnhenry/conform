// Link records for the Window Algebra adapter (constrain#1, #4, #6).
//
// A link is data: an ordered list of window IDs plus how they relate. The links live in the manager's own state, in
// Window Algebra's extension-data slot under one namespace (`state.extensions[NAMESPACE]`, an envelope `{ version, value: { links: [...] } }`), so they are
// saved, restored, undone, redone, replayed and cloned with the workspace and can never drift from it, and no rule operation
// touches them. The manager validates and migrates them through `registration`. A state saved by Window Algebra 0.2.0 kept
// each link as an inert carrier rule in `config.rules` (payload version 1): those are still read, and converted on first write.
// Nothing here imports Window Algebra; it reads the plain state objects.
/** The version of the link payload in the slot. 3 added `span`; a version 2 payload reads unchanged (no link had a span). */
export const LINK_VERSION=3;
/** The version of a links document that holds no `span`: a reader of the previous release can still read it. */
export const BASE_DOCUMENT_VERSION=2;
/** The extension-data namespace the links are kept under. */
export const NAMESPACE='@johnhenry/constrain/window-algebra';
/** The version of the legacy carrier payload (Window Algebra 0.2.0 states). */
export const CARRIER_VERSION=1;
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
export const CATEGORY={'invalid-input':'invalid','self-referential-condition':'invalid','malformed':'invalid','unsupported-version':'invalid','future-version':'invalid',
 'unknown-target':'missing','foreign-reference':'missing','unknown-link':'missing','unknown-group':'missing','no-candidate':'missing',
 'duplicate-link':'conflict','nonportable':'conflict','nothing-to-undo':'conflict','infeasible':'conflict','limit-exceeded':'conflict','disposed':'conflict','stage-unavailable':'conflict',
 'restore-failed':'failed','solver-threw':'failed'};
export const categoryOf=reason=>CATEGORY[reason]??'conflict';
/** A rejected result in the shared contract: `ok`, `outcome`, `reason`, `category`, optional `detail` and `message`. */
export const failure=(reason,message,detail,extra)=>({ok:false,outcome:'rejected',reason,category:categoryOf(reason),message,...(detail===undefined?{}:{detail}),...extra});
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
/** Turn a rejected manager result into the adapter's contract. What else the manager said (and that it was the manager) is under `detail`; the manager's category is kept. */
export const fromManager=(result,fallback)=>{
 const failed=result.failed;
 const reason=failed?.reason??result.reason??fallback;
 const detail=result.detail??failed?.detail;
 return {ok:false,outcome:'rejected',reason,category:result.category??failed?.category??categoryOf(reason),message:`The manager refused: ${reason}`,detail:{...(detail===undefined?{}:isObject(detail)?detail:{value:detail}),source:'window-algebra'}};
};
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const validId=id=>typeof id==='string'&&id.length>0&&id.length<=MAX_ID_LENGTH&&!(id in Object.prototype)&&![...id].some(ch=>ch.charCodeAt(0)<32);
export const validLinkId=validId;
const freeze=link=>Object.freeze({...link,members:Object.freeze([...link.members]),...(link.span?{span:Object.freeze([...link.span])}:{})});
/** Every window a link involves: its members, then the windows its last member spans (they act in the same solve). */
export const involved=link=>link.span?.length?[...link.members,...link.span.filter(id=>!link.members.includes(id))]:link.members;
/** Validate plain link data (window IDs, not references). Unknown keys are rejected, never dropped. */
export const checkLink=(raw,{enabled=true}={})=>{
 const bad=(message,detail)=>failure('invalid-input',message,detail);
 if(!isObject(raw))return bad('A link is an object');
 for(const key of Object.keys(raw))if(!['id','members','axis','order','gap','size','align','enabled','span'].includes(key))return bad(`Unknown link option ${JSON.stringify(key)}`,{option:key});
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
 let span;
 if(raw.span!==undefined){
  if(!Array.isArray(raw.span)||raw.span.length<1||raw.span.length>MAX_MEMBERS||!raw.span.every(validId))return bad('span is a list of window IDs',{option:'span'});
  if(new Set(raw.span).size!==raw.span.length)return bad('span names a window once',{option:'span'});
  if(raw.span.includes(members.at(-1)))return bad('The last member cannot span itself',{option:'span'});
  if(new Set([...members,...raw.span]).size>MAX_MEMBERS)return bad(`A link involves at most ${MAX_MEMBERS} windows`,{option:'span'});
  span=raw.span;
 }
 const flag=raw.enabled===undefined?enabled:raw.enabled;
 if(typeof flag!=='boolean')return bad('enabled is a boolean',{option:'enabled'});
 return {ok:true,link:freeze({id:raw.id,members,axis,order,gap,size,align,enabled:flag,...(span?{span}:{})})};
};
const payload=link=>JSON.stringify({v:CARRIER_VERSION,members:link.members,axis:link.axis,order:link.order,gap:link.gap,size:link.size,align:link.align});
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
 if(data.v>CARRIER_VERSION)return problem('future-version',`Link payload version ${data.v} was saved by a newer release (this one reads ${CARRIER_VERSION})`,{version:data.v});
 if(Object.keys(data).some(key=>!KEYS.includes(key)))return problem('malformed','The link payload has unknown fields');
 const {v:_version,...fields}=data;
 const checked=checkLink({id,...fields,enabled:rule.enabled!==false});
 if(!checked.ok)return problem('malformed',checked.message,{option:checked.detail?.option});
 return {ok:true,link:checked.link};
};
const cache=new WeakMap();
/** The link record kept in the slot (a plain object of JSON values). */
export const plain=link=>({id:link.id,members:[...link.members],axis:link.axis,order:link.order,gap:link.gap,size:link.size,align:link.align,enabled:link.enabled,...(link.span?.length?{span:[...link.span]}:{})});
const SLOT_KEYS=['links'];
/** Read the slot's payload: the links, and a problem for each entry that is not one. `null` when `value` is not a payload at all. */
export const decodeValue=value=>{
 if(!isObject(value)||!Array.isArray(value.links)||Object.keys(value).some(key=>!SLOT_KEYS.includes(key)))return null;
 const links=[],problems=[],seen=new Set();
 for(const [index,raw] of value.links.entries()){
  const checked=isObject(raw)&&typeof raw.enabled==='boolean'?checkLink(raw):failure('invalid-input','A stored link needs a boolean enabled');
  const id=isObject(raw)&&typeof raw.id==='string'?raw.id:`#${index}`;
  if(!checked.ok){problems.push(Object.freeze({ok:false,reason:'malformed',category:'invalid',message:checked.message,id,index,...(checked.detail?.option===undefined?{}:{option:checked.detail.option})}));continue;}
  if(seen.has(checked.link.id)){problems.push(Object.freeze({ok:false,reason:'malformed',category:'invalid',message:`Link ${JSON.stringify(checked.link.id)} appears twice`,id,index}));continue;}
  seen.add(checked.link.id);links.push(checked.link);
 }
 return {links,problems};
};
/** The legacy carriers (Window Algebra 0.2.0 states) in a rule list: their links, their problems and the rule ids to remove. */
export const readCarriers=rules=>{
 const links=[],problems=[],ids=[];
 if(Array.isArray(rules))for(const rule of rules){
  const item=decode(rule);
  if(!item)continue;
  if(item.ok){links.push(item.link);ids.push(rule.id);}else problems.push(Object.freeze(item));
 }
 return {links,problems,ids};
};
/** Every link and every unreadable entry in a manager state. The slot wins; a state with carrier rules and no slot (saved by Window Algebra 0.2.0) reads them (`legacy: true`). Cached per payload (a state is immutable). */
export const readLinks=state=>{
 const value=state?.extensions?.[NAMESPACE]?.value;
 if(value!==undefined&&value!==null&&typeof value==='object'){
  let hit=cache.get(value);
  if(!hit){
   const read=decodeValue(value)??{links:[],problems:[Object.freeze({ok:false,reason:'malformed',category:'invalid',message:'The link data is not a { links } object',id:NAMESPACE})]};
   hit={links:Object.freeze(read.links),problems:Object.freeze(read.problems),legacy:false};
   cache.set(value,hit);
  }
  return hit;
 }
 const rules=state?.config?.rules;
 if(!Array.isArray(rules)||!rules.some(rule=>typeof rule?.id==='string'&&rule.id.startsWith(RULE_PREFIX)))return EMPTY;
 let hit=cache.get(rules);
 if(!hit){
  const read=readCarriers(rules);
  hit={links:Object.freeze(read.links),problems:Object.freeze(read.problems),legacy:true,carriers:Object.freeze(read.ids)};
  cache.set(rules,hit);
 }
 return hit;
};
const EMPTY=Object.freeze({links:Object.freeze([]),problems:Object.freeze([]),legacy:false});
/** `null`, or a refusal, when `links` cannot all hold (a group past the cap, contradicting links). Needs the solver: injected so this file stays data. */
let judge=()=>null;
export const setJudge=fn=>{judge=fn;};
const verdictCache=new Map();
/** The extension-data registration for Window Algebra's `createWindowManager({ extensionData })`: validates what is set and what arrives by load, restore, replay and clone, and migrates older payloads. */
export const registration=Object.freeze({
 version:LINK_VERSION,
 validate(value){
  const read=decodeValue(value);
  if(!read)return {reason:'malformed',detail:{message:'The link data is { links: [...] }'}};
  if(read.problems.length)return {reason:'malformed',detail:{message:read.problems[0].message,link:read.problems[0].id,index:read.problems[0].index}};
  const key=JSON.stringify(value);
  let verdict=verdictCache.get(key);
  if(verdict===undefined){
   const refusal=overCap(read.links)??judge(read.links);
   verdict=refusal?{reason:refusal.reason,detail:{message:refusal.message,...refusal.detail}}:true;
   verdictCache.set(key,verdict);
   if(verdictCache.size>64)verdictCache.delete(verdictCache.keys().next().value);
  }
  return verdict;
 },
 // Data from before the first release of the slot form: links without an `enabled` flag are on. Version 2 to 3 changes nothing (3 only adds `span`).
 migrate:(from,value)=>from>=2||!isObject(value)||!Array.isArray(value.links)?value:{links:value.links.map(link=>isObject(link)?{enabled:true,...link}:link)},
});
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
 const all=involved(link);
 for(const id of all){const reason=ineligibleReason(state,id);if(reason)out.push({window:id,reason});}
 if(!out.length){
  const first=state.windows[link.members[0]].workspace;
  for(const id of all)if(state.windows[id].workspace!==first)out.push({window:id,reason:'different-workspaces'});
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
  for(const link of links)if(!chosen.has(link)&&involved(link).some(m=>members.includes(m))){
   chosen.add(link);grew=true;
   for(const m of involved(link))if(!members.includes(m))members.push(m);
  }
 }
 if(!chosen.size)return null;
 const ordered=links.filter(link=>chosen.has(link));
 const seen=[];
 for(const link of ordered)for(const m of involved(link))if(!seen.includes(m))seen.push(m);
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
