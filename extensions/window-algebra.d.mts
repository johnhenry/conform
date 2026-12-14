/// <reference lib="esnext.disposable" />
import type {Rect,FailureCategory} from '../model/index.mjs';

// Structural types only: nothing here imports @johnhenry/window-algebra, and every shape below is satisfied by the real
// manager, state and policies (tests/window-algebra.types.mts checks that against the installed package).

/** What a window reference is to the adapter: the manager's frozen handle for a window id. Window Algebra's `WindowRef` satisfies it. */
export interface WindowRefLike {readonly id:string;readonly exists:boolean}
/** A window named by id, or by a reference from the same manager (`wm.ref(id)`). */
export type WindowTarget=string|WindowRefLike;
/** The manager methods the adapter uses. Window Algebra's `WindowManager` satisfies it; the parameters are left open on purpose. */
export interface WindowManagerLike {
 readonly getState:(...args:never[])=>object;
 readonly dispatch:(...args:never[])=>unknown;
 readonly simulate:(...args:never[])=>unknown;
 readonly transaction:(...args:never[])=>unknown;
 readonly subscribe:(...args:never[])=>unknown;
 readonly ref:(...args:never[])=>WindowRefLike;
 readonly snapshot:(...args:never[])=>unknown;
 readonly restoreState:(...args:never[])=>unknown;
 /** The extension-data slot the links are kept in (Window Algebra 0.3). */
 readonly setExtensionData:(...args:never[])=>unknown;
 readonly extensionNamespaces:readonly {readonly namespace:string;readonly version:number}[];
}
/** What a geometry policy is told. Window Algebra's `PolicyContext` satisfies it. */
export interface PolicyContextLike {readonly id:string;readonly root:string;readonly proposal:Readonly<Record<string,ProposedRectLike>>;readonly kind:'move'|'resize'|'snap'|'detach';readonly state:object;readonly window:object;readonly command:object;readonly intent:object;readonly companion?:object}
/** What `checkAll` is told: the whole edit once it is final. `id` and `root` are the window a command names (none for some commands); `kind` is `'other'` for a command that is not a move, resize, snap or detach; `proposal` holds the floating windows the command changed and `settled` says who changed what. */
export interface JointContextLike {readonly id?:string;readonly root?:string;readonly kind:'move'|'resize'|'snap'|'detach'|'other';readonly state:object;readonly command:object;readonly proposal:Readonly<Record<string,ProposedRectLike>>;readonly settled?:Readonly<Record<string,{readonly requested:ProposedRectLike;readonly final:ProposedRectLike;readonly changedBy:readonly string[];readonly askedBy?:readonly string[]}>>;readonly changed?:readonly string[];readonly window?:object}
/** The numeric fields of a proposed placement. */
export type ProposedRectLike=Partial<Rect>;

/** Why a window cannot take part in a link right now. Linking is suspended, never an error, and resumes by itself. */
export type SuspensionReason='unknown-window'|'not-a-window'|'scratchpad'|'minimized'|'maximized'|'fullscreen'|'popped-out'|'tiled'|'unresolved-placement'|'degenerate-size'|'conflicting-limits'|'different-workspaces'|'stage-hidden'|'stage-zero-size'|'stage-unresolved'|'stage-unavailable';
/** One reason a link is suspended: the window that causes it, or the stage. */
export interface Suspension {window?:string;reason:SuspensionReason;detail?:Record<string,unknown>}
/** Whether a link acts: `active`, `disabled` by its owner, or `suspended` (with reasons) until its windows and stage allow it. */
export interface LinkStatus {readonly state:'active'|'disabled'|'suspended'|'removed';readonly reasons:readonly Suspension[]}
/** How the windows of a link relate. `axis` x puts them side by side in order, y stacks them. `order` says whether that order is inline (reading direction) or physical (left to right on screen). `size` keeps equal widths, heights or both. `align` aligns the other axis at its start (top for x), center or end. `gap` is a fixed distance in stage units. */
export interface LinkOptions {id?:string;members:readonly WindowTarget[];axis?:'x'|'y';order?:'logical'|'physical';gap?:number;size?:'width'|'height'|'both'|'none';align?:'start'|'center'|'end';enabled?:boolean;
 /** The last member stretches across these windows on the other axis: its start edge is the first one's, its end edge the last one's (in placement order). They join the link's group but not its chain, so a console can span an editor and a preview that are linked side by side. */
 span?:readonly WindowTarget[]}
/** A link as saved with the workspace: plain data, window ids only. */
export interface LinkRecord {readonly id:string;readonly members:readonly string[];readonly axis:'x'|'y';readonly order:'logical'|'physical';readonly gap:number;readonly size:'width'|'height'|'both'|'none';readonly align:'start'|'center'|'end';readonly enabled:boolean;readonly span?:readonly string[]}
/** A link as a connection reads it: the record with member references and its live status. */
export interface LinkView extends Omit<LinkRecord,'members'> {readonly members:readonly WindowRefLike[];readonly status:LinkStatus}
/** The stable handle for a link id. Like a window reference it is an identity: it survives edits, undo and restore, and goes stale (`exists` false) when the link is removed. */
export interface LinkHandle {
 readonly id:string;readonly exists:boolean;readonly link:LinkView|undefined;readonly members:readonly WindowRefLike[];readonly enabled:boolean;readonly status:LinkStatus;
 /** Turn the link on, placing its windows first (one step). */
 enable(options?:PlaceOptions):LinkResult;
 disable(options?:PlaceOptions):LinkResult;
 toggle(options?:PlaceOptions):LinkResult;
 /** Change members or options. The id never changes. */
 update(patch:Partial<Omit<LinkOptions,'id'>>,options?:PlaceOptions):LinkResult;
 remove(options?:PlaceOptions):LinkResult;
 /** Place the windows where the link wants them, in one step. */
 realign():LinkResult;
 toString():string;toJSON():string;
}
/** How a link edit runs. `place` (default true): also place the windows; `false` only changes the link and the next edit of a member repairs the group. `dryRun`: compute the result (`moved`, a refusal) and change nothing. `history: false`: the edit rides with the step before it (what reconciling groups use). `name`: the undo step's label. `gesture`: join the open gesture's step, so a persistent snap and the drag that made it are one undo. */
export interface PlaceOptions {place?:boolean;dryRun?:boolean;history?:false;name?:string;gesture?:string}
/** A window moved by a link edit, a realignment or a preview. */
export interface MoveReport {readonly id:string;readonly from:Rect;readonly to:Rect}
/** What stands between a request and a placement: a link rule, a native size limit, the stage, or the placement that was asked for. */
export type Blocker=
 |{kind:'link-gap';link:string;between:readonly string[]}
 |{kind:'link-size';link:string;match:'width'|'height'|'both'}
 |{kind:'link-align';link:string;align:'start'|'center'|'end'}
 |{kind:'link-span';link:string;window:string;across:readonly string[]}
 |{kind:'native-limit';window:string;limit:string;value?:unknown;expected?:Rect;proposed?:Rect}
 |{kind:'pinned';window:string;fields:readonly string[]}
 |{kind:'stage';width?:number;height?:number}
 |{kind:'host-policy';window:string;expected:Rect;proposed:Rect;policies?:readonly string[]}
 |{kind:'unknown'};
/** A refusal. `reason` is the stable code and `category` the shared coarse class; everything else is under `detail`. A manager refusal keeps its own reason, with `detail.source: 'window-algebra'`. */
export interface LinkFailure {ok:false;outcome:'rejected';reason:string;category:FailureCategory;message:string;detail?:Record<string,unknown>}
/** An accepted link edit. `moved` lists the windows it placed; `wa` is the manager's own result for the one transaction. */
export interface LinkSuccess {ok:true;outcome:'applied'|'adjusted'|'unchanged';edits:readonly unknown[];moved?:readonly MoveReport[];link?:LinkHandle;links?:readonly string[];removed?:readonly string[];suspended?:readonly {id:string;reasons:readonly Suspension[]}[];steps?:readonly unknown[];wa?:unknown}
export type LinkResult=LinkSuccess|LinkFailure;
/** The accepted result of `preview`: the manager's dry run plus where each window would go. Nothing was changed. */
export interface PreviewResult {ok:boolean;outcome:string;state:object;edits?:readonly unknown[];reason?:string;category?:FailureCategory;detail?:Record<string,unknown>;moves:readonly MoveReport[];[key:string]:unknown}
/** A refusal the links caused, for the host to show: the window, the links involved and what blocks the placement. */
export interface LinkRejection {readonly window:string|undefined;readonly command:unknown;readonly reason:string;readonly links:readonly string[];readonly blockedBy:readonly Blocker[];readonly message:string;readonly event:unknown}
/** The bypass for one gesture: hold a modifier, or call `next()` as the accessible equivalent. */
export interface Bypass {
 /** Whether the next gesture or command ignores the links. */
 readonly active:boolean;
 /** Whether `next()` is waiting for a gesture. */
 readonly pending:boolean;
 /** The next gesture (or one command) ignores the links, then they resume. */
 next():void;
 /** Withdraw `next()`. */
 cancel():void;
 /** Ignore the links while held; release or dispose it to resume. */
 hold():Release;
 /** Hold the bypass while `key` (default Alt) is down on `target` (default document); released on keyup, blur and dispose. */
 attach(target?:EventTarget,options?:{key?:string;window?:EventTarget}):Release;
 subscribe(listener:(active:boolean)=>void):Release;
}
/** A release: call it, or `dispose()` it, or leave a `using` block. Releasing twice is safe. */
export interface Release extends Disposable {():void;dispose():void;readonly closed:boolean}
/** What a reflow did to each group of linked windows. */
export interface ReflowGroup {links:readonly string[];state:'moved'|'unchanged'|'waiting'|'infeasible'|'rejected';reason?:string;detail?:unknown;moved?:readonly string[]}
export interface ReflowResult {ok:true;outcome:'applied'|'unchanged';groups:readonly ReflowGroup[];stage:StageRead}
/** A document of links: versioned plain data with no callbacks, nodes or solver instances. */
export interface LinksDocument {kind:'constrain/window-algebra/links';version:number;links:readonly LinkRecord[]}
/** The live connection between linked windows and one manager. Disposing it releases listeners and timers; the links stay with the workspace. */
export interface Connection extends Disposable {
 readonly closed:boolean;
 /** Every link in the workspace, with its status. */
 readonly links:readonly LinkView[];
 /** Stored links that could not be read (malformed, or a carrier of an unreadable version). */
 readonly problems:readonly LinkProblem[];
 readonly bypass:Bypass;
 link(id:string):LinkHandle|undefined;
 add(spec:LinkOptions,options?:PlaceOptions):LinkResult;
 update(id:string,patch:Partial<Omit<LinkOptions,'id'>>,options?:PlaceOptions):LinkResult;
 remove(id:string,options?:PlaceOptions):LinkResult;
 enable(id:string,options?:PlaceOptions):LinkResult;
 disable(id:string,options?:PlaceOptions):LinkResult;
 toggle(id:string,options?:PlaceOptions):LinkResult;
 realign(id?:string):LinkResult;
 prune():LinkResult;
 /** Fit linked windows to the stage as it is now: no history step, no manager re-creation. */
 reflow():ReflowResult|LinkFailure;
 /** Pass this to `attachInput({ dispatch })` so the bypass covers a whole gesture. */
 dispatch(command:object,options?:object):unknown;
 /** The manager's dry run (a command or a callback) plus where each window would go. */
 preview(commandOrCallback:object|((staged:never)=>unknown),options?:object):PreviewResult|LinkFailure;
 onRejected(listener:(rejection:LinkRejection)=>void):Release;
 export():LinksDocument;
 import(document:LinksDocument,options?:PlaceOptions&{mode?:'replace'|'merge';only?:readonly string[]}):LinkResult;
 /** Restore a workspace snapshot (or its JSON string) after checking its links. A refusal changes nothing. */
 restore(saved:object|string):LinkResult;
 dispose():void;
}
/** What the stage reads as right now: the rectangle linked windows may occupy, or why there is none. */
export type StageRead={readonly ok:true;readonly rect:Readonly<Rect>}|{readonly ok:false;readonly reason:'stage-hidden'|'stage-zero-size'|'stage-unresolved'|'stage-unavailable';readonly detail?:Record<string,unknown>};
/** A stage reading. A size or rectangle is in stage units (placement coordinates, x from the inline-start edge). `{ rect, space, spaces }` converts from another space with Window Algebra's `createCoordinateSpaces`; `{ rect, coordinates: 'physical', stageWidth }` mirrors a physical rectangle under right-to-left. `{ hidden: true }` and `null` say there is no usable stage. CSS lengths, percentages and non-finite numbers are never read as pixels. */
export type StageInput=
 |{width:number;height:number;x?:number;y?:number;hidden?:undefined}
 |{rect:{x?:number;y?:number;width:number;height:number};space?:'stage'|'output'|'viewport'|'desktop';output?:string;spaces?:{convertRect(...args:never[]):unknown};coordinates?:'placement'|'physical';stageWidth?:number}
 |{hidden:true}
 |null;
/** The stage control floating windows share: read it, set it, subscribe to it, or let it follow an element. */
export interface StageControl {
 read(direction?:'ltr'|'rtl'):StageRead;
 readonly status:'ready'|'hidden'|'zero-size'|'unresolved'|'unavailable';
 /** Replace the reading. Returns whether it changed (an equal reading does nothing). */
 set(input:StageInput):boolean;
 subscribe(listener:(read:StageRead)=>void):()=>void;
 /** Follow an element's content box (clientWidth and clientHeight). A hidden or detached element is `stage-hidden`. */
 observe(element:{readonly isConnected:boolean;readonly clientWidth:number;readonly clientHeight:number},options?:{ResizeObserver?:new(callback:(...args:never[])=>void)=>{observe(target:unknown):void;disconnect():void}}):Release;
}
/** The preference: it answers for the edited window, the nearest placement the links allow. Weight 1 by default; bypassable by `bypass: ['constrain/links']` or `['link:<id>']` (a bare `bypass: true` skips it, but the integrity requirement still moves the other members). */
export interface LinksPolicy {
 readonly name:'constrain/links';readonly kind:'preference';readonly weight:number;
 applies(ctx:PolicyContextLike):boolean;
 prefer(rect:Readonly<ProposedRectLike>,ctx:PolicyContextLike):ProposedRectLike|null;
}
/** The requirement: it names the other members as companions, refuses a placement no link can live with (`detail.reason: 'link-infeasible'`) and, once per command over the final joint placement, one a host policy broke (`'link-broken'`), with `detail.blockedBy`. It stands aside only for `bypass: ['constrain/links']` and the links named `link:<id>`. */
export interface LinksIntegrityPolicy {
 readonly name:'constrain/links:integrity';readonly kind:'requirement';
 applies(ctx:PolicyContextLike|JointContextLike):boolean;
 companions(rect:Readonly<ProposedRectLike>,ctx:PolicyContextLike):Record<string,ProposedRectLike>|null;
 check(rect:Readonly<ProposedRectLike>,ctx:PolicyContextLike):true|LinkVerdict;
 checkAll(ctx:JointContextLike):true|LinkVerdict;
}
/** A refusing verdict of the integrity requirement. */
export type LinkVerdict={ok:false;reason:string;detail:{window:string;links:readonly string[];blockedBy:readonly Blocker[];message:string}};
/** The two policies, as a tuple of those exact types (not a widened list or map). Pass them as `createWindowManager({ policies })`. */
export type FloatingWindowPolicies=readonly [LinksPolicy,LinksIntegrityPolicy];
/** `stage` is a reading, a function returning one, or a control from `createStage`. `weight` (default 1) is the preference's weight. `contain: false` lets linked windows leave the stage (an unbounded canvas, `config.bounds: 'none'`, does that already). */
export interface FloatingWindowsOptions {stage?:StageInput|(()=>StageInput)|StageControl;weight?:number;contain?:boolean}
/** What `floatingWindows` returns: the policies, the extension-data registration, the stage control, a reader of a state's links and the connection factory. */
export interface FloatingWindows {
 readonly policies:FloatingWindowPolicies;
 /** Pass as `createWindowManager({ extensionData })`: the manager then validates the links and refuses a newer payload wherever a state arrives. */
 readonly extensionData:{readonly '@johnhenry/constrain/window-algebra':LinksRegistration};
 readonly stage:StageControl;
 readonly options:{readonly weight:number;readonly contain:boolean};
 /** The links a manager state holds (pure; no manager needed). */
 links(state:object):readonly LinkRecord[];
 /** Connect a manager that was created with these policies. `schedule` (default: the next animation frame) says when a coalesced reflow runs. */
 connect(wm:WindowManagerLike,options?:{schedule?:(task:()=>void)=>unknown}):Connection;
}
/** A stored link that could not be read: `id` is the link (or its position), `rule` the carrier rule of a 0.2.0 state. */
export interface LinkProblem {readonly reason:'malformed'|'unsupported-version'|'future-version';readonly category:FailureCategory;readonly message:string;readonly id:string;readonly index?:number;readonly rule?:string;readonly option?:string;readonly version?:number}
/** The registration the manager keeps for the links: Window Algebra's `{ version, validate, migrate }`. */
export interface LinksRegistration {readonly version:number;validate(value:PlainJson):true|{reason:string;detail?:Record<string,unknown>};migrate(fromVersion:number,value:PlainJson):PlainJson}
/** Plain JSON, what the extension-data slot holds. */
export type PlainJson=null|boolean|number|string|PlainJson[]|{[key:string]:PlainJson};
/** The links of a manager state and what could not be read. `legacy` is true for a state saved by Window Algebra 0.2.0, whose links are carrier rules (the connection converts them). */
export interface LinksRead {readonly links:readonly LinkRecord[];readonly problems:readonly LinkProblem[];readonly legacy:boolean}
/** The current version of the link data (the slot's schema version, and a links document's). Newer data is refused as `future-version`. */
export const LINK_VERSION:2;
/** The extension-data namespace the links are kept under in `state.extensions`. */
export const NAMESPACE:'@johnhenry/constrain/window-algebra';
/** The most windows one group (links joined by shared members) may hold: a link that would make a bigger one is refused with `limit-exceeded`. */
export const MAX_COMPONENT:6;
/** The preference's name, also the `bypass` name that skips every link. */
export const POLICY_NAME:'constrain/links';
/** The requirement's name. */
export const INTEGRITY_NAME:'constrain/links:integrity';
/** Create the geometry policies, the stage control and the connection factory for linked floating windows.
 * @example const floating = floatingWindows({ stage: { width: 1280, height: 720 } });
 * const wm = createWindowManager({ policies: floating.policies, extensionData: floating.extensionData, history: true });
 */
export function floatingWindows(options?:FloatingWindowsOptions):FloatingWindows;
/** Create a stage control: a size or rectangle that can change, with subscribers and an element observer. */
export function createStage(source?:StageInput|(()=>StageInput)):StageControl;
/** Read the links from a manager state, and the entries that are malformed or from another version. Pure. */
export function readLinks(state:object):LinksRead;
/** The links of a manager state as a versioned plain-data document. */
export function exportLinks(state:object):LinksDocument;
/** Validate a links document without touching anything: `{ ok: true, links }`, or `malformed`, `unsupported-version` or `future-version`. */
export function checkLinkDocument(document:unknown):{ok:true;links:readonly LinkRecord[]}|LinkFailure;
/** Turn a `command/rejected` event the links caused into what a host shows. */
export function describeRejection(event:object,command?:unknown):LinkRejection;
