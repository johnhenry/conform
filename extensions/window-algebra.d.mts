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
 import(document:LinksDocument,options?:PlaceOptions&{mode?:'replace'|'merge';only?:readonly string[];restoring?:Readonly<Record<string,Rect>>}):LinkResult;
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
/** The current version of the link data (the slot's schema version: 3 added `span`; a links document is written as version 2 when no link spans, so the previous release can read it). Newer data is refused as `future-version`. */
export const LINK_VERSION:3;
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

// ---- persistent snapping (constrain#8) ----
/** Where a snap candidate puts the dropped window relative to its target: `before` or `after` it along the axis, in placement order. */
export type SnapSide='before'|'after';
/** One link a drop could become. `kind` is `edge` when the windows are flush and `gap` otherwise; `rect` is where the dropped window lands; `link` is the link it would add (pass it to `connection.add` with an id). */
export interface SnapCandidate {readonly key:string;readonly window:string;readonly target:string;readonly axis:'x'|'y';readonly side:SnapSide;readonly kind:'edge'|'gap';readonly gap:number;readonly align:'start'|'center'|'end';readonly distance:number;readonly cross:number;readonly score:number;readonly rect:Rect;readonly link:{members:readonly [string,string];axis:'x'|'y';order:'logical';gap:number;size:'width'|'height'|'both'|'none';align:'start'|'center'|'end'}}
/** A candidate that was left out because the two windows are already linked. */
export interface SnapSkipped {readonly key:string;readonly target:string;readonly reason:'duplicate';readonly link:string}
export interface SnapCandidatesOptions {threshold?:number;gap?:'measured'|number;size?:'width'|'height'|'both'|'none';axes?:readonly ('x'|'y')[];links?:readonly {id:string;members:readonly string[]}[]}
/** The candidates, nearest first, and what was skipped. */
export interface SnapCandidates {readonly candidates:readonly SnapCandidate[];readonly skipped:readonly SnapSkipped[]}
/** The live preview of a persistent snap: the chosen candidate, whether the windows can take it and where each would go (or why not). */
export interface SnapPreview {readonly candidate:SnapCandidate;readonly spec:object;readonly ok:boolean;readonly moves:readonly MoveReport[];readonly failure?:LinkFailure}
export interface SnapState {readonly phase:'idle'|'previewing';readonly window:string|undefined;readonly candidates:readonly SnapCandidate[];readonly skipped:readonly SnapSkipped[];readonly selected:number|null;readonly preview:SnapPreview|null;readonly active:boolean;readonly armed:boolean}
/** What a release that tried to make a link came to: the connection's result (or its refusal), with the window, the candidate and the link spec. A refused link leaves the drop as it was and no link. */
export type SnapResult=(LinkResult|LinkFailure)&{readonly window:string;readonly candidate:SnapCandidate;readonly spec:object};
/** A release whose link was refused. */
export type SnapRefusal=LinkFailure&{readonly window:string;readonly candidate:SnapCandidate;readonly spec:object};
export interface SnapOptions extends SnapCandidatesOptions {modifier?:string;name?:string;onResult?:(result:SnapResult)=>void;onRejected?:(result:SnapRefusal)=>void}
/** The persistent-snap controller made by `createSnap`. */
export interface SnapController extends Disposable {
 readonly closed:boolean;readonly active:boolean;readonly armed:boolean;readonly state:SnapState;readonly threshold:number;readonly modifier:string;
 /** What the last release that tried to make a link came to, or `null`. */
 readonly lastResult:SnapResult|null;
 arm():void;disarm():void;hold():Release;
 attach(target?:EventTarget,options?:{key?:string;window?:EventTarget}):Release;
 propose(id:string,options?:{rect?:Rect}):{ok:true;window:string;candidates:readonly SnapCandidate[];skipped:readonly SnapSkipped[]}|LinkFailure;
 /** A number steps through the candidates (wrapping); `{ index }` or `{ key }` picks one. `false` without a preview or such a candidate. */
 select(choice:number|{index:number}|{key:string}):boolean;
 /** `wm.beginEdit`, labelled with the snap's `name` while the snap is active, so a release that becomes a link shows it in the undo label. */
 edit(id:string,options?:object):unknown;
 onResult(listener:(result:SnapResult)=>void):Release;onRejected(listener:(result:SnapRefusal)=>void):Release;
 link(id:string,options?:{target?:string;key?:string;index?:number;place?:boolean;name?:string;dryRun?:boolean}):(LinkResult&{candidate?:SnapCandidate});
 unlink(id:string,options?:{target?:string}):LinkResult|{ok:true;outcome:string;removed:readonly string[]};
 subscribe(listener:(state:SnapState)=>void):Release;
 cancel():void;dispose():void;
}
/** The links a window could take from where it was dropped, nearest first. Pure and deterministic. @example const {candidates}=snapCandidates({id:'mars',rect},[{id:'earth',rect:earth}],{threshold:24}); */
export function snapCandidates(window:{id:string;rect:Rect},others:readonly {id:string;rect:Rect}[],options?:SnapCandidatesOptions):SnapCandidates;
/** Watch the manager's gestures and turn a modified release into a link, committed with the drop as one undo step. @example const snap=createSnap(wm,connection);snap.attach(document); */
export function createSnap(wm:WindowManagerLike&{readonly subscribeGestures:(...args:never[])=>unknown},connection:Connection,options?:SnapOptions):SnapController;

// ---- seeing and explaining links (constrain#9) ----
/** One rule a link stands for: what it relates, which fields of which windows it can set, and a sentence for it. */
export interface LinkRule {readonly id:string;readonly kind:'link-gap'|'link-size'|'link-align'|'link-span';readonly link:string;readonly windows:readonly string[];readonly fields:Readonly<Record<string,readonly string[]>>;readonly text:string}
/** One field of an edit: what was asked, what was accepted, whether it was `requested`, `adjusted` (not what was asked) or `indirect` (another window a rule moved). `because` is the rules that changed it in this command; `couldSet` the others that can set that field but did not; `limits` the native limits at work (the value sits on the limit, or was rounded to an increment); `otherLimits` the window's other limits for that dimension. */
export interface FieldExplanation {readonly window:string;readonly field:'x'|'y'|'width'|'height';readonly requested:unknown;readonly accepted:unknown;readonly status:'requested'|'adjusted'|'indirect';readonly because:readonly LinkRule[];readonly couldSet:readonly LinkRule[];readonly limits:readonly NativeLimit[];readonly otherLimits:readonly NativeLimit[]}
/** A native size limit of a window. */
export interface NativeLimit {readonly kind:'native-limit';readonly window:string;readonly limit:string;readonly value:unknown}
export interface EditExplanation {readonly ok:boolean;readonly window:string|undefined;readonly fields:readonly FieldExplanation[];readonly requested:readonly string[];readonly adjusted:readonly string[];readonly indirect:readonly string[];readonly rules:readonly LinkRule[]}
/** A way out of a refusal. `action` is what `applyRecovery` does. */
export interface RecoveryAction {readonly id:string;readonly action:'cancel'|'undo'|'bypass-next'|'set-gap'|'disable-link'|'remove-link';readonly label:string;readonly link?:string;readonly patch?:{readonly gap:number}}
/** What to draw for one link. */
export interface LinkDescription {readonly id:string;readonly enabled:boolean;readonly status:LinkStatus;readonly members:readonly string[];readonly axis:'x'|'y';readonly order:'logical'|'physical';readonly gap:number;readonly size:'width'|'height'|'both'|'none';readonly align:'start'|'center'|'end';readonly span?:readonly string[];readonly rules:readonly LinkRule[];readonly rects:Readonly<Record<string,Rect>>;readonly distances:readonly {between:readonly [string,string];value:number;expected:number;holds:boolean;a:{x:number;y:number};b:{x:number;y:number};label:string}[];readonly guides:readonly {axis:'x'|'y';at:number;from:number;to:number;align:string;label:string}[];readonly outline:Rect|null;readonly complete:boolean}
export interface LinkScene {readonly links:readonly LinkDescription[];readonly groups:readonly {id:string;links:readonly string[];members:readonly string[];outline:Rect|null}[];readonly direction:'ltr'|'rtl'}
/** A Window Algebra overlay annotation (plain data). */
export type OverlayAnnotation={id?:string;kind:string;[key:string]:unknown};
/** The part of Window Algebra's overlay the adapter uses (`createOverlay({ root, wm })`). */
export interface OverlayLike {show(annotation:OverlayAnnotation):unknown;remove(id:string):unknown;session(name?:string):{show(annotation:OverlayAnnotation):unknown;cancel():unknown;commit():unknown}}
/** The links drawn on a Window Algebra overlay. */
export interface LinkOverlay extends Disposable {
 readonly closed:boolean;readonly selected:string|null;
 select(id:string|null):boolean;
 trace(target:string|{window:string;field:string}):readonly LinkRule[];untrace():void;
 propose(result:LinkResult,note?:string):void;cancel():void;refresh():void;clear():void;dispose():void;
}
export interface LinkOverlayOptions {wm:WindowManagerLike;connection:Connection;snap?:SnapController;gapHandle?:boolean;onSelect?:(id:string|null)=>void;onPreview?:(event:{kind:'snap'|'gap';state?:SnapState;result?:LinkResult})=>void}
/** The rules a link stands for. @example linkRules({id:'row',members:['a','b'],axis:'x',gap:10,size:'width',align:'start'}) */
export function linkRules(link:Pick<LinkRecord,'id'|'members'|'axis'|'gap'|'size'|'align'>&{span?:readonly string[]}):readonly LinkRule[];
/** The rules of the enabled links that can set `field` of `window`. */
export function traceField(source:object|readonly LinkRecord[],window:string,field:string):readonly LinkRule[];
/** Every window a rule involves. */
export function affectedBy(rule:LinkRule):readonly string[];
/** What an edit did, field by field. */
export function explainEdit(input:{command?:object;result:object;state?:object;settled?:Readonly<Record<string,{changedBy?:readonly string[];askedBy?:readonly string[]}>>}):EditExplanation;
/** The ways out of a refusal the links caused. */
export function recoveryFor(refusal:object):readonly RecoveryAction[];
/** Run one recovery action. */
export function applyRecovery(context:{wm:WindowManagerLike&{readonly canUndo:boolean;readonly undo:(...args:never[])=>unknown};connection:Connection},action:{action:string;link?:string;patch?:object}):LinkResult;
/** What to draw for every link of the workspace. */
export function describeLinks(wm:WindowManagerLike,connection:Connection):LinkScene;
/** The overlay annotations for a scene. */
export function linkAnnotations(scene:LinkScene,options?:{selected?:string}):readonly OverlayAnnotation[];
/** Draw links with Window Algebra's overlay. */
export function createLinkOverlay(overlay:OverlayLike,options:LinkOverlayOptions):LinkOverlay;

// ---- automatic groups and conditional activation (constrain#26, #27) ----
export type PredicateValue=string|number|boolean|null;
/** A serializable predicate: `all`, `any`, `not`, a test of a window field, an external input, or another window's field. Thresholds (`gt`, `gte`, `lt`, `lte`) may carry a `hysteresis` band. */
export type Predicate=
 |{all:readonly Predicate[]}|{any:readonly Predicate[]}|{not:Predicate}
 |{field:string;op:'equals'|'notEquals'|'startsWith'|'endsWith'|'includes';value:PredicateValue}|{field:string;op:'in';value:readonly PredicateValue[]}|{field:string;op:'gt'|'gte'|'lt'|'lte';value:number;hysteresis?:number}|{field:string;op:'exists'}
 |{input:string;op:'equals'|'notEquals'|'startsWith'|'endsWith'|'includes';value:PredicateValue}|{input:string;op:'in';value:readonly PredicateValue[]}|{input:string;op:'gt'|'gte'|'lt'|'lte';value:number;hysteresis?:number}|{input:string;op:'exists'}
 |{window:string;field:string;op:'equals'|'notEquals'|'startsWith'|'endsWith'|'includes';value:PredicateValue}|{window:string;field:string;op:'in';value:readonly PredicateValue[]}|{window:string;field:string;op:'gt'|'gte'|'lt'|'lte';value:number;hysteresis?:number}|{window:string;field:string;op:'exists'};
/** The link options a group gives its members (never `span`). */
export interface GroupLink {axis?:'x'|'y';order?:'logical'|'physical';gap?:number;size?:'width'|'height'|'both'|'none';align?:'start'|'center'|'end'}
/** A group: who belongs (`match` or `members`), how they are bucketed and ordered, the link they get, and when it acts (`when`, with the layout `otherwise`). A function for `match` or `when` works but is not portable: it is never saved silently. */
export interface GroupDefinition {id:string;match?:Predicate|((window:object,state:object)=>boolean);members?:readonly string[];groupBy?:'none'|'workspace'|'parent'|{field:string};order?:'id'|'title'|'created';link?:GroupLink;otherwise?:GroupLink|null;when?:Predicate|((scope:{inputs:object;state:object})=>boolean);release?:'keep'|'restore';minMembers?:number;overflow?:'truncate'|'skip';priority?:number;exclude?:readonly string[];missing?:'inactive'|'hold'}
export interface GroupBucketStatus {readonly key:string;readonly link:string;readonly members:readonly string[];readonly left:readonly {id:string;reason:string}[];readonly state:'linked'|'singleton'|'empty'|'limited'|'blocked'|'idle'|'dismissed'}
/** Where a group stands. After a refusal: `failure` and `blockedBy` say what prevented the change; the group is as it was. */
export interface GroupStatus {readonly state:'new'|'active'|'inactive'|'suspended'|'failed';readonly active?:boolean;readonly condition?:{value:boolean;missing:readonly string[]};readonly buckets?:readonly GroupBucketStatus[];readonly failure?:{reason?:string;category?:string;message?:string;detail?:unknown};readonly blockedBy?:readonly Blocker[]}
export interface GroupChange {group:string;change:'added'|'updated'|'removed'|'activated'|'released';link?:string;members?:readonly string[];joined?:readonly string[];left?:readonly string[];geometry?:'placed'|'retained'|'restored'}
/** What a reconcile did. `ok: false` (outcome `rejected`, with `reason`, `category`, `message`, `detail` and the `group`) when a group it was asked about could not be applied; `failures` lists every group that failed in this pass, and what the other groups changed stands. */
export interface ReconcileResult {ok:boolean;outcome:'applied'|'unchanged'|'deferred'|'rejected';changes:readonly GroupChange[];groups:Readonly<Record<string,GroupStatus>>;failures:readonly {group:string;reason?:string;category?:string;message?:string;detail?:unknown}[];reason?:string;category?:string;message?:string;detail?:unknown;group?:string}
export interface GroupsDocument {kind:'constrain/window-algebra/groups';version:number;groups:readonly GroupDefinition[];exclusions:readonly string[];dismissed:readonly string[];nonportable:readonly {id:string;options:readonly string[]}[]}
export interface GroupsController extends Disposable {
 readonly closed:boolean;readonly inputs:Readonly<Record<string,unknown>>;readonly groups:readonly string[];
 define(definition:GroupDefinition):(ReconcileResult&{group:string;portable:boolean;nonportable:readonly string[]})|LinkFailure;
 undefine(id:string,options?:{links?:'remove'|'keep'}):LinkResult|{ok:true;outcome:string;removed:readonly string[];kept?:readonly string[]};
 suspend(id:string):LinkResult|{ok:true;outcome:string;suspended:string};resume(id:string):ReconcileResult|LinkFailure|{ok:true;outcome:string};
 exclude(window:string,options?:{group?:string}):ReconcileResult|LinkFailure;include(window:string,options?:{group?:string}):ReconcileResult|LinkFailure;
 dismiss(group:string,bucket:string):ReconcileResult|LinkFailure;undismiss(group:string,bucket:string):ReconcileResult|LinkFailure;
 setInputs(patch:Record<string,unknown>):boolean;
 reconcile(scope?:readonly string[]):ReconcileResult|LinkFailure;flush():ReconcileResult|LinkFailure;retry(id?:string):ReconcileResult|LinkFailure;
 get(id:string):Readonly<GroupDefinition>|undefined;
 status():Readonly<Record<string,GroupStatus>>;status(id:string):GroupStatus|undefined;
 export(options?:{strict?:boolean}):GroupsDocument|LinkFailure;import(document:GroupsDocument):(ReconcileResult&{groups:Readonly<Record<string,GroupStatus>>})|LinkFailure;
 subscribe(listener:(status:Readonly<Record<string,GroupStatus>>)=>void):Release;dispose():void;
}
/** Check a predicate without evaluating it: `{ ok: true }` or an `invalid-input` refusal whose `detail.path` points at the fault. */
export function checkPredicate(predicate:unknown):{ok:true}|LinkFailure;
/** Evaluate a predicate against `{ window?, state?, inputs?, memory? }`: `{ value, missing }`. */
export function evaluatePredicate(predicate:Predicate,scope?:{window?:object;state?:object;inputs?:Record<string,unknown>;memory?:Map<string,boolean>}):{value:boolean;missing:readonly string[]};
/** Keep the links of automatic groups in step with the windows, and switch them with external conditions. @example const groups=createGroups(wm,connection);groups.define({id:'terminals',match:{field:'title',op:'startsWith',value:'Terminal'},link:{size:'width',gap:8}}); */
export function createGroups(wm:WindowManagerLike,connection:Connection,options?:{schedule?:(task:()=>void)=>unknown;inputs?:Record<string,unknown>}):GroupsController;
