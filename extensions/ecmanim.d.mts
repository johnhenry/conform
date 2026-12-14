import type {Rect,Point,CoordinateSpace,ObjectReference,Expression,Handle,RuleGroup,FailureCategory,FailureCode,ConflictExplanation,TransactionOptions,Layout} from '../model/index.mjs';

/** A rectangle, or an ecmanim style result: `{ ok: true, rect }`, or `{ ok: false, reason }` when it is unavailable. */
export type RectLike=Rect|{readonly ok:true;readonly rect:Rect}|{readonly ok:false;readonly reason:string;readonly [key:string]:unknown};
/** How much to trust a measured number. ecmanim names the same four values. */
export type MetricQuality='measured'|'scaled'|'estimated'|'unavailable';
/** One measured line of text. A baseline of null means it is not known, which is different from 0. */
export interface TextLineLike {baseline:number|null;layout?:RectLike;ink?:RectLike}
/** Structural text metrics (ecmanim's `measureText` result in scene units, Y up). Every field is optional and null means missing, never 0. */
export interface TextMetricsLike {
 /** Checked against the scene's space. */
 stamp?:{readonly space?:CoordinateSpace;readonly [key:string]:unknown};
 lines?:readonly TextLineLike[];capHeight?:number|null;xHeight?:number|null;layout?:RectLike;ink?:RectLike;
 quality?:Partial<Record<'layout'|'baselines'|'verticalMetrics'|'capHeight'|'ink',MetricQuality>>;provisional?:boolean;
}
/** A sampled path or graphic point in scene coordinates, or an unavailable one. */
export type AnchorSample=Point|{readonly ok:true;readonly point:Point}|{readonly ok:false;readonly reason:string};
/** ecmanim's whole `measureAnchors` report. `anchors` are points (edge midpoints, corners, center, start, end, centroid), `undefinedAnchors` say why one is missing, `pathSamples` are addressable as `path:<index>`. */
export interface AnchorReportLike {
 readonly anchors:Readonly<Record<string,Point>>;
 readonly undefinedAnchors?:ReadonlyArray<{readonly anchor:string;readonly reason:string}>;
 readonly pathSamples?:readonly Point[];
 /** Checked against the scene's space. */
 readonly stamp?:{readonly space?:CoordinateSpace;readonly [key:string]:unknown};
 readonly basisUsed?:string;readonly [key:string]:unknown;
}
/** One measured object. The rectangle is in the scene's Y-up space and `x`, `y` is its minimum (bottom-left) corner. */
export interface SceneMeasurement {
 id:string;rect:RectLike;
 /** The measurement's coordinate space. It must equal the scene's space; a missing label is trusted. */
 space?:CoordinateSpace;
 /** False makes the item an obstacle: it is read, never moved. Default true. */
 movable?:boolean;
 /** False marks an envelope of a rotated or curved shape: results report it as conservative. */
 exact?:boolean;
 parent?:string;children?:readonly string[];text?:TextMetricsLike;anchors?:Readonly<Record<string,AnchorSample>>|AnchorReportLike;
 z?:number;rotation?:number;scale?:number|readonly number[];name?:string;
}
export interface SceneOptions {
 /** The visible scene as a Y-up rectangle. */
 frame:Rect;
 /** Region every movable item must stay inside. Default: the frame. At most 10000 scene units on a side. */
 safe?:Rect;
 /** Space the measurements are in. Default: ecmanim's camera space (`scene` units, centered, Y up). */
 space?:CoordinateSpace;
 /** At least one movable item; at most 16 movable items. */
 items:readonly SceneMeasurement[];
}
export type SceneReason=FailureCode|'space-mismatch'|'degenerate-size'|'nested-targets'|'duplicate-id'|'unsupported-geometry'|'size-changed'|'unknown-target'|'stale-measurement'|'metric-unavailable'|'anchor-unavailable'|'unknown-anchor'|'budget-exhausted'|'plan-rejected'|'apply-failed'|'solver-threw'|'stale-candidate'|'unknown-candidate'|'repeated-state'|'not-approved'|'no-match'|'detached'|'cancelled'|'bake-failed'|'stale-bake'|'inverse-impossible'|'no-bake'|'malformed'|'unsupported-version'|'future-version'|'unknown-kind';
/** Accepted geometry in scene space. `rects` is always the accepted state. */
export interface SceneSuccess {ok:true;outcome:'applied'|'adjusted'|'unchanged';rects:Record<string,Rect>;handle?:Handle;requested?:Partial<Point>;accepted?:Partial<Point>}
/** Nothing changed. Read `reason` and `category`; an infeasible request carries a minimal explanation. */
export interface SceneRejection {ok:false;outcome:'rejected';reason:SceneReason;category:FailureCategory;message:string;detail?:Record<string,unknown>;rects?:Record<string,Rect>;conflict?:ConflictExplanation|null}
export type SceneResult=SceneSuccess|SceneRejection;
/** An anchor resolved on one item: a fixed measured offset from a rectangle edge plus a symbolic reference to that edge. */
export interface SceneAnchor {
 ok:true;id:string;kind:'rect'|'measured'|'sampled';axis:'x'|'y'|'point';exact:boolean;quality?:MetricQuality;provisional?:boolean;note?:string;
 edge?:'left'|'top'|'right'|'bottom'|'centerX'|'centerY';offset?:number;expression?:Expression;
 point?:Point;edgeX?:'left';edgeY?:'top';offsetX?:number;offsetY?:number;x?:Expression;y?:Expression;
}
export type AnchorResult=SceneAnchor|SceneRejection;
/** Rules built from anchors. They are not applied until you pass `rules` to `scene.add`. */
export type RulesResult={ok:true;rules:RuleGroup;axis?:'x'|'y';fallback?:Array<{id:string;anchor:string;reason:string}>;sampled?:boolean}|SceneRejection;
/** Where to pin: edges and centers in scene coordinates. `x` and `y` are the minimum corner. `top` is the larger y. */
export type PinAt=Partial<Record<'x'|'y'|'left'|'right'|'top'|'bottom'|'centerX'|'centerY',number>>;
export interface PlannedItem {id:string;from:Rect;to:Rect;delta:{dx:number;dy:number};carries:readonly string[];z?:number;rotation?:number;scale?:number|readonly number[];name?:string}
export interface PlanDiagnostic {severity:'error'|'warning'|'note';reason:string;category:FailureCategory;ids:string[]}
/** Accepted geometry, frozen, ready for `applyPlan`. */
export interface ScenePlan {readonly ok:true;readonly version:1;readonly space:CoordinateSpace;readonly frame:Rect;readonly safe:Rect;readonly items:readonly PlannedItem[];readonly moved:readonly string[];readonly diagnostics:readonly PlanDiagnostic[]}
/** The scene's own hands: re-measure and write. `write` moves one object, a group once. */
export interface PlanIO {measure(id:string):RectLike|null|undefined;write(id:string,rect:Rect,item:PlannedItem):void;epsilon?:number}
export type ApplyResult={ok:true;outcome:'applied'|'unchanged';applied:string[]}|(SceneRejection&{applied:string[]});
/** One measured composition solved in container terms (top-left, Y down) and reported back in scene terms. */
export interface Scene {
 readonly space:CoordinateSpace;readonly frame:Rect;readonly safe:Rect;
 /** Accepted geometry in scene space. */
 readonly rects:Record<string,Rect>;
 /** The rectangles as they were measured. */
 readonly measured:Record<string,Rect>;
 readonly ids:string[];readonly fixedIds:string[];
 /** The underlying layout, in container coordinates. For references and advanced use only. */
 readonly layout:Layout;
 has(id:string):boolean;
 /** A layout-owned reference in container terms: `above` means higher on screen. Throws for an unknown or fixed id. */
 ref(id:string):ObjectReference;
 /** Edges of a fixed (non-movable) measurement as plain container numbers. */
 fixed(id:string):Readonly<{id:string;rect:Rect;left:number;top:number;right:number;bottom:number;centerX:number;centerY:number}>;
 toContainer(rect:Rect):Rect;fromContainer(rect:Rect):Rect;
 add(...rules:RuleGroup[]):SceneResult;
 remove(handle:Handle):SceneResult;
 replace(handle:Handle,...rules:RuleGroup[]):SceneResult;
 /** Move a minimum corner. Sizes are measured and cannot be edited. */
 edit(id:string,patch:Partial<Point>):SceneResult;
 pinRules(id:string,at:PinAt,options?:{name?:string}):RuleGroup[];
 /** Require edges or centers at scene coordinates. Release with `remove(handle)`. */
 pin(id:string,at:PinAt,options?:{name?:string}):SceneResult;
 contain(id:string,region:Rect,options?:{name?:string;strength?:'required'|'strong'|'medium'|'weak';weight?:number}):RuleGroup;
 cover(id:string,region:Rect,options?:{name?:string;strength?:'required'|'strong'|'medium'|'weak';weight?:number}):RuleGroup;
 /** A rectangle, typographic or sampled anchor of one item. */
 anchor(id:string,name:string):AnchorResult;
 align(specs:ReadonlyArray<readonly [string,string]>,options?:{optical?:boolean|'strict';name?:string;strength?:'required'|'strong'|'medium'|'weak';weight?:number}):RulesResult;
 attach(a:readonly [string,string],b:readonly [string,string],options?:{dx?:number;dy?:number;axis?:'x'|'y'|'both';name?:string;strength?:'required'|'strong'|'medium'|'weak';weight?:number}):RulesResult;
 transaction(fn:(scene:Scene)=>void,options?:TransactionOptions):SceneResult;
 simulate(fn:(scene:Scene)=>void,options?:TransactionOptions):SceneResult;
 explainConflict():ConflictExplanation|null;
 undo():SceneResult;redo():SceneResult;
 insert(item:SceneMeasurement):SceneResult;
 delete(id:string):SceneResult;
 plan(options?:{label?:string}):ScenePlan|SceneRejection;
}
/** Create a measured scene. Throws a TypeError carrying `reason` and `category` for malformed input. */
export declare const createScene:(options:SceneOptions)=>Scene;
/** Apply a plan to a scene all or nothing. */
export declare const applyPlan:(plan:ScenePlan|SceneRejection,io:PlanIO)=>ApplyResult;
/** Convert a Y-up rectangle (minimum corner) to the top-left, Y-down container of `frame`. */
export declare const toContainerRect:(rect:Rect,frame:Rect)=>Rect;
/** Inverse of `toContainerRect`. */
export declare const fromContainerRect:(rect:Rect,frame:Rect)=>Rect;
/** Make the gaps between consecutive items equal along an axis. */
export declare const equalGaps:(refs:readonly ObjectReference[],options?:{axis?:'x'|'y';name?:string;strength?:'required'|'strong'|'medium'|'weak';weight?:number})=>RuleGroup;
/** Space centers evenly along an axis. */
export declare const distributeCenters:(refs:readonly ObjectReference[],options?:{axis?:'x'|'y';name?:string;strength?:'required'|'strong'|'medium'|'weak';weight?:number})=>RuleGroup;

/** Which side of what it avoids an item goes on, in screen terms. */
export type Side='left'|'right'|'above'|'below';
export interface PlaceObstacle {id?:string;rect:Rect;exact?:boolean}
export interface PlacePreference {id:string;near:Point;weight?:number}
export interface PlaceProblem {
 frame:Rect;safe?:Rect;space?:CoordinateSpace;
 /** Movable items, plus any `movable: false` item, which is an obstacle. At most 16 movable. */
 items:readonly SceneMeasurement[];
 obstacles?:readonly PlaceObstacle[];
 /** Regions no item may touch. Rectangles only. */
 exclusions?:ReadonlyArray<Rect|{rect:Rect;exact?:boolean}>;
 /** Pairs allowed to overlap. `'*'` matches any id. */
 allowOverlap?:ReadonlyArray<readonly [string,string]>;
 clearance?:number;itemGap?:number;
 prefer?:readonly PlacePreference[];
 pins?:Readonly<Record<string,PinAt>>;
 /** Extra required rules in container terms, built per solve from the scene. */
 rules?:(scene:Scene)=>RuleGroup|undefined;
 strategy?:'search'|'greedy'|'fixed-order';
 axis?:'x'|'y';
 limits?:{nodes?:number};
}
export interface PlacedItem {id:string;rect:Rect;from:Rect;delta:{dx:number;dy:number}}
export interface PlaceViolation {reason:string;ids:string[]}
export interface PlaceCandidate {choices:string[];status:string;displacement?:number;collisions?:string[][]}
export interface PlaceSuccess {
 ok:true;outcome:'planned'|'unchanged';strategy:'search'|'greedy'|'fixed-order';placements:PlacedItem[];rects:Record<string,Rect>;plan:ScenePlan;scene:Scene;
 score:{displacement:number;preference:number};verified:boolean;violations:PlaceViolation[];allowedOverlaps:PlaceViolation[];
 nodes?:number;optimal?:boolean;budgetStopped?:boolean;choices?:Array<{a:string;b:string;side:Side}>;candidates?:PlaceCandidate[];order?:string[];conservative?:string[];notes?:string[];note?:string;
}
/** `infeasible` is proved. `budget-exhausted` and `unresolved` are unknown. `unsupported-geometry` names input that is not a rectangle. */
export type PlaceFailure=SceneRejection&{strategy?:string;candidates?:PlaceCandidate[];nodes?:number};
export type PlaceResult=PlaceSuccess|PlaceFailure;
/** Place items clear of obstacles and exclusions with minimum movement. Nothing is applied. */
export declare const placeAround:(problem:PlaceProblem)=>PlaceResult;
/** Audit rectangles against a problem without using any solver. */
export declare const checkPlacements:(problem:Pick<PlaceProblem,'frame'|'safe'|'items'|'obstacles'|'exclusions'|'allowOverlap'|'clearance'|'itemGap'>,rects:Readonly<Record<string,Rect>>)=>{ok:boolean;violations:PlaceViolation[];allowedOverlaps:PlaceViolation[]};

/** What ecmanim hands a placement solver. Camera space, Y up. */
export interface SolverProblem {version?:1;stamp?:unknown;space?:CoordinateSpace;frame:Rect;safe?:Rect|null;items:ReadonlyArray<{id:string;name?:string;rect:Rect;movable?:boolean}>}
export type SolverProposal={ok:true;placements:ReadonlyArray<{id:string;rect:Rect}>}|{ok:false;reason:string;category?:FailureCategory;detail?:unknown;message?:string};
/** A plain synchronous function with a cache fingerprint: the shape of ecmanim's `PlacementSolver`. Every solver made here has one. */
export type EcmanimSolver=((problem:SolverProblem)=>SolverProposal)&{fingerprint:string};
export interface PlacementSolverOptions extends Omit<PlaceProblem,'frame'|'safe'|'space'|'items'> {fingerprint?:string}
/** A solver for ecmanim's `planPlacement({ solver })`. Its fingerprint is derived from the options (function source text included) unless you pass one. */
export declare const createPlacementSolver:(options?:PlacementSolverOptions)=>EcmanimSolver;

export interface LabelInput {id:string;rect:RectLike;anchor:Point;side?:Side;
 /** Distance from the anchor to this label, overriding the placer's `offset`. May be negative (the label's near edge past the anchor). */
 offset?:number;leader?:boolean;z?:number;rotation?:number;scale?:number|readonly number[];name?:string}
export interface LabelScore {movement:number;previous:number;leaderLength:number;crossings:number;sideChanges:number;overlaps:number;total:number}
export interface LabelOptions {
 frame:Rect;safe?:Rect;space?:CoordinateSpace;
 /** Required space between labels and from obstacles. Default 0.1. */
 gap?:number;
 /** Distance from the anchor to the label. Default `gap`. */
 offset?:number;
 /** Allowed sides in order of preference. Labels may name their own. Default `['right']`. */
 sides?:readonly Side[];
 /** `anchor` sorts each side by its anchors, `fixed` follows the list, `flexible` drops the order rule and searches. */
 order?:'anchor'|'fixed'|'flexible'|{mode?:'anchor'|'fixed'|'flexible';axis?:'x'|'y'};
 /** The axis labels are ordered along: `'y'` stacks them in a column, `'x'` in a row. Default: by side (left and right stack in a column). Ordering rules only join labels whose ranges on the other axis overlap. */
 stackingAxis?:'x'|'y';
 obstacles?:readonly PlaceObstacle[];
 /** False removes leaders. `minLength` hides leaders shorter than it. */
 leaders?:boolean|{minLength?:number};
 weights?:Partial<Omit<LabelScore,'total'|'previous'|'leaderLength'|'crossings'|'sideChanges'|'overlaps'|'movement'>&{movement:number;previous:number;leader:number;crossing:number;sideChange:number;overlap:number}>;
 strategy?:'optimal'|'greedy'|'native';
 maxCandidates?:number;limits?:{nodes?:number};
 /** Weight of a soft pull toward the previous placement. Default 0. */
 stability?:number;
 labels?:readonly LabelInput[];
 /** Labels pinned from the start: `{ id: { x, y, left, right, top, bottom, centerX, centerY } }`. */
 pins?:Readonly<Record<string,PinAt>>;
}
export interface LabelPlacement {id:string;rect:Rect;from:Rect;side:Side;anchor:Point;delta:{dx:number;dy:number};pinned:boolean;z?:number;rotation?:number;scale?:number|readonly number[];name?:string}
export interface LeaderLine {id:string;from:Point;to:Point;length:number;visible:boolean;reason?:'hidden'|'short'}
export interface LabelCandidate {sides:Record<string,Side>;ok:boolean;score?:LabelScore;reason?:string;category?:FailureCategory}
export interface LabelSuccess {
 ok:true;outcome:'planned'|'unchanged';strategy:'optimal'|'greedy'|'native';placements:LabelPlacement[];rects:Record<string,Rect>;leaders:LeaderLine[];
 crossings:Array<{kind:'leader-leader'|'leader-label'|'leader-obstacle';ids:[string,string]}>;overlaps:{before:Array<[string,string]>;after:Array<[string,string]>};
 displacement:{total:number;perLabel:Record<string,number>};score:LabelScore|{total:number};candidates:LabelCandidate[];truncated?:boolean;optimal?:boolean;plan?:ScenePlan;retained:false;
 unavoidable?:Array<{kind:string;ids:[string,string]}>;note?:string;
}
/** A rejection keeps the last accepted placement: `retained` is true and `placements` and `rects` are what was there before. */
export type LabelRejection=SceneRejection&{strategy?:string;retained:true;placements:LabelPlacement[];rects:Record<string,Rect>;candidates?:LabelCandidate[];truncated?:boolean};
export type LabelResult=LabelSuccess|LabelRejection;
export interface LabelPlacer {
 readonly ids:string[];readonly placements:LabelPlacement[];readonly rects:Record<string,Rect>;
 place():LabelResult;
 insert(label:LabelInput):LabelResult;
 remove(id:string):LabelResult;
 update(id:string,patch:{rect?:RectLike;anchor?:Point;side?:Side}):LabelResult;
 reorder(ids:readonly string[]):LabelResult;
 pin(id:string,at:PinAt):LabelResult;
 release(id:string):LabelResult;
 showLeader(id:string):LabelResult;
 hideLeader(id:string):LabelResult;
 removeLeader(id:string):LabelResult;
}
/** Place measured labels near their anchors with a gap, safe bounds, pins and leaders. */
export declare const createLabelPlacer:(options:LabelOptions)=>LabelPlacer;
/** An anchor point, optionally with the space it was measured in. */
export type LabelAnchor=Point|(Point&{space?:CoordinateSpace})|{point:Point;space?:CoordinateSpace};
export interface LabelSolverOptions extends Omit<LabelOptions,'frame'|'safe'|'space'|'labels'|'leaders'> {
 /** Anchor points by item id, in the problem's space unless `anchorSpace` or the value says otherwise. */
 anchors?:Readonly<Record<string,LabelAnchor>>|((id:string)=>LabelAnchor|undefined);
 /** The space every anchor is in, when it is not the problem's. A different space needs `anchorTransform`; without it the solve fails with `space-mismatch`. */
 anchorSpace?:CoordinateSpace;
 /** Convert an anchor to the problem's space: a function, or `{ center, zoom }` for a camera pan and zoom: camera = (world - center) * zoom. */
 anchorTransform?:((point:Point,problem:SolverProblem)=>Point)|{center?:Point;zoom?:number};
 /** Pins in the problem's space (camera, Y up, minimum corner for `x`/`y`). */
 pins?:Readonly<Record<string,PinAt>>;
 fingerprint?:string;
}
/** A label solver for ecmanim's `planPlacement({ solver })`. Positions only. */
export declare const createLabelSolver:(options?:LabelSolverOptions)=>EcmanimSolver;

/** What `adaptTopLeftSolver` hands a solver: a container with its origin at the top-left, Y down, `rect.x/y` the top-left corner. */
export interface TopLeftProblem {
 version:1;container:{width:number;height:number};safe:Rect|null;
 items:ReadonlyArray<{id:string;name?:string;rect:Rect;movable:boolean}>;
 rules:{gap?:number;/** id to the item's top-left corner. */pins?:Readonly<Record<string,Point>>;/** id to the point the item wants to stay level with. */anchors?:Readonly<Record<string,Point>>;readonly [extra:string]:unknown};
}
export type TopLeftProposal={ok:true;placements:ReadonlyArray<{id:string;rect:Rect}>}|{ok:false;reason:string;category:FailureCategory;detail?:unknown;message?:string};
export type TopLeftSolver=((problem:TopLeftProblem)=>TopLeftProposal)&{fingerprint:string};
export interface TopLeftSolverOptions extends Omit<LabelOptions,'frame'|'safe'|'space'|'labels'|'leaders'|'pins'|'sides'|'offset'|'gap'> {
 /** Gap when the problem's rules have none. Default 0.1. */
 gap?:number;fingerprint?:string;
}
/** A solver for ecmanim's top-left slot, in its own coordinates: honours `rules.gap`, `rules.pins` (exact top-left corners) and `rules.anchors`. */
export declare const createTopLeftSolver:(options?:TopLeftSolverOptions)=>TopLeftSolver;

// --- Reversible repairs (constrain#32) ---------------------------------------------------------------------------------------------------
export type EntrySpec=
 |{kind:'pin';id:string;at:PinAt}
 |{kind:'contain';id:string;region:Rect}
 |{kind:'above'|'below'|'leftOf'|'rightOf';item:string;anchor:string;gap?:number}
 |((scene:Scene,context:{name:string})=>RuleGroup|RuleGroup[]);
export interface CompositionRelaxation {id:string;label?:string;/** The weaker spec, or null to drop the entry. */spec:EntrySpec|null;cost?:number}
export interface CompositionEntryOptions {role?:'pin'|'gap'|'contain'|'rule'|string;strength?:'required'|'strong'|'medium'|'weak';enabled?:boolean;locked?:boolean;minGap?:number;relax?:readonly CompositionRelaxation[];ids?:readonly string[]}
export interface CompositionEntry extends CompositionEntryOptions {name:string;spec:EntrySpec}
export interface CompositionOptions {
 frame:Rect;safe?:Rect;space?:CoordinateSpace;items:readonly SceneMeasurement[];entries?:readonly CompositionEntry[];
 allowOverlap?:ReadonlyArray<readonly [string,string]>;ignore?:ReadonlyArray<{kind?:string;ids?:readonly string[]}>;
 /** Items already dropped (what `toJSON` records). */dropped?:readonly string[];
 repairs?:{widen?:ReadonlyArray<{name:string;safe:Rect}>;wrap?:ReadonlyArray<{id:string;name?:string;rect:Rect;policy?:'reflow'|'variant'}>;drop?:readonly string[];approve?:readonly string[]};
}
export interface CompositionViolation {kind:string;ids:string[];axis?:'width'|'height';requested?:number;available?:number}
export interface CompositionInspection {
 ok:boolean;outcome?:'satisfied'|'violations'|'rejected';revision:number;
 rects?:Record<string,Rect>;violations:CompositionViolation[];ignored?:CompositionViolation[];allowedOverlaps?:CompositionViolation[];
 /** Requested (measured) and available (safe area) size of each movable item. */
 dimensions:Record<string,{requested:{width:number;height:number};available:{width:number;height:number}}>;
 entries:Array<{name:string;role:string;state:'applied'|'limiting'|'blocked'|'skipped'|'disabled'|'invalid'|'unreachable'|'pending'}>;
 limiting:string[];blockedBy?:string;conflict:ConflictExplanation|null;proposed?:Record<string,{dx:number;dy:number}>;
 reason?:string;category?:FailureCategory;message?:string;
 /** What repairs do not cover. */
 unsupported:string[];
}
export type RepairChanges=({ok:true;empty?:boolean;paths:string[];values:unknown[];rules:Record<string,unknown>;membership?:{removed:string[];added:string[]};[extra:string]:unknown})|{ok:false;reason:string;message:string};
export interface RepairCandidate {
 id:string;kind:'translate'|'relax'|'release-axis'|'unpin'|'shrink-gap'|'widen'|'wrap'|'variant'|'drop';label:string;cost:number;rank:number;base:number;reversible:true;
 available:boolean;blocked?:'not-approved';requires?:string;resolves:boolean;improves?:boolean;displacement?:number;
 ops:readonly unknown[];
 /** A model diff (`diffSnapshots`) of the composition before and after the repair, with object names replaced by item ids; a dropped item only reports `membership`. */
 changes:RepairChanges;preview?:{ok:boolean;rects?:Record<string,Rect>;moved:Array<{id:string;dx:number;dy:number}>;violations:CompositionViolation[];reason?:string;limiting?:string[]};
}
export interface RepairSuggestions {ok:true;clean:boolean;base:number;current:CompositionInspection;candidates:readonly RepairCandidate[];budget:{solves:number;stopped:boolean};note?:string}
export type CompositionResult={ok:true;outcome:'applied'|'unchanged';revision:number;inspection?:CompositionInspection;changes?:RepairChanges;restorable?:number}|SceneRejection;
export interface Composition {
 readonly revision:number;
 readonly entries:ReadonlyArray<{name:string;role:string;enabled:boolean;locked:boolean;ids:string[];portable:boolean}>;
 readonly accepted:{revision:number;rects:Record<string,Rect>}|null;
 define(name:string,spec:EntrySpec,options?:CompositionEntryOptions):CompositionResult;
 setEnabled(name:string,enabled:boolean):CompositionResult;
 remeasure(updates:ReadonlyArray<{id:string;rect:Rect}>):CompositionResult;
 allowOverlap(a:string,b:string):CompositionResult;
 ignore(scope:{kind?:string;ids?:readonly string[]}):CompositionResult;
 unignore(scope:{kind?:string;ids?:readonly string[]}):CompositionResult;
 inspect():CompositionInspection;
 explain():CompositionInspection&{lines:string[]};
 rulesFor(target:string|{id:string}):{ok:true;id:string;rules:Array<{name:string;role:string;enabled:boolean;state:string;limiting:boolean}>}|SceneRejection;
 suggest(options?:{limit?:number;maxSolves?:number;includeUnresolved?:boolean}):RepairSuggestions;
 accept(candidate:RepairCandidate):CompositionResult;
 reject(candidate:RepairCandidate):{ok:true;outcome:'applied'}|SceneRejection;
 restore():CompositionResult;
 toJSON():unknown;
}
/** Author a composition as data, inspect and explain it, and get ranked repairs that are previewed, never auto-applied, and reversible. */
export declare const createComposition:(options:CompositionOptions)=>Composition;

// --- Variants across aspect ratios (constrain#35) --------------------------------------------------------------------------------------
export type VariantMetrics={width?:number;height?:number;aspect?:number;orientation?:'landscape'|'portrait'|'square'}&{readonly [metric:string]:unknown};
export type Comparison={gt?:number;gte?:number;lt?:number;lte?:number;eq?:number};
export type VariantCondition=
 |{all:readonly VariantCondition[]}|{any:readonly VariantCondition[]}|{not:VariantCondition}
 |{metric:string}&Comparison
 |{orientation:'landscape'|'portrait'|'square'}
 |{[metric:string]:number|Comparison}
 |((metrics:VariantMetrics)=>boolean);
export interface VariantSpec {id:string;when:VariantCondition;priority?:number}
export interface VariantDecision {
 selected:string|null;basis:'matched'|'held'|'manual'|'fallback'|'no-match';previous:string|null|undefined;metrics:VariantMetrics;
 matches:Array<{id:string;priority:number;strict:boolean;relaxed:boolean;portable:boolean;why:Array<{metric:string;op:string;value:number|string;actual:number|string|null;ok:boolean;missing?:boolean}>}>;note?:string;
}
export type VariantSelection=({ok:true}&VariantDecision)|(SceneRejection&{decision:VariantDecision});
export interface VariantSelectorOptions {variants:readonly VariantSpec[];fallback?:'original'|'reject'|string;hysteresis?:number}
export interface VariantSelector {
 readonly active:string|null;readonly overridden:string|null;readonly ids:string[];
 peek(metrics:VariantMetrics):VariantSelection;commit(decision:VariantSelection):string|null;select(metrics:VariantMetrics):VariantSelection;
 override(id:string|null):{ok:true;override:string|null}|SceneRejection;reset():void;portable():boolean;
}
/** Choose a variant from external metrics before solving: hysteresis, priority then declaration order, a stated fallback. */
export declare const createVariantSelector:(options:VariantSelectorOptions)=>VariantSelector;
/** Add `aspect` and `orientation` to width and height. Throws a TypeError for a non-positive size. */
export declare const readMetrics:(metrics:VariantMetrics)=>VariantMetrics;
export interface VariantDefinition extends VariantSpec {
 frame?:Rect;safe?:Rect;rules?:(scene:Scene,metrics:VariantMetrics)=>RuleGroup|RuleGroup[]|undefined;
 /** Reserve a band: these items are centered in it and the others solve in what remains. */
 band?:{side:'top'|'bottom'|'left'|'right';size:number;ids:readonly string[]};
 /** Alternative measurements (a reflowed caption), used only when `allowReflow` is on. */
 reflow?:Readonly<Record<string,Rect>>;
}
export interface VariantSceneOptions {
 frame:Rect;safe?:Rect;space?:CoordinateSpace;items:readonly SceneMeasurement[];rules?:(scene:Scene,metrics:VariantMetrics)=>RuleGroup|RuleGroup[]|undefined;
 variants?:readonly VariantDefinition[];fallback?:'original'|'reject'|string;hysteresis?:number;allowReflow?:boolean;
}
export type VariantUpdate=
 |{ok:true;outcome:'resolved'|'switched';variant:string;previous:string|null|undefined;switched:boolean;rects:Record<string,Rect>;frame:Rect;safe:Rect;band?:Rect;decision:VariantDecision}
 |(SceneRejection&{decision?:VariantDecision;retained:{variant:string;rects:Record<string,Rect>}|null});
export interface VariantScene {
 readonly variant:string|null;readonly rects:Record<string,Rect>;readonly selector:VariantSelector;
 update(metrics:VariantMetrics):VariantUpdate;fresh(metrics:VariantMetrics):VariantUpdate;
 replaceContent(items:ReadonlyArray<Partial<SceneMeasurement>&{id:string}>):{ok:true;outcome:'resolved'|'unchanged';variant?:string;rects?:Record<string,Rect>}|(SceneRejection&{retained:unknown});
 override(id:string|null):VariantUpdate|{ok:true;outcome:'unchanged'}|SceneRejection;
}
/** Solve one composition in several formats, always from the original measurements; a failed switch changes nothing. */
export declare const createVariantScene:(options:VariantSceneOptions)=>VariantScene;

// --- Disposable bindings (constrain#36) --------------------------------------------------------------------------------------------------
export interface BindingContext {time:number;params:Readonly<Record<string,number>>;driver(rule:string):string|undefined;movable(id:string):boolean}
export type RuleBuilder=(scene:Scene,context:BindingContext)=>RuleGroup|RuleGroup[]|undefined;
export type ParameterSource=number|((time:number)=>number)|{value(time:number):number};
export interface BindingOptions {
 rules?:Readonly<Record<string,RuleBuilder|{build:RuleBuilder;enabled?:boolean}>>;pins?:Readonly<Record<string,PinAt>>;drivers?:Readonly<Record<string,string>>;
 parameters?:Readonly<Record<string,ParameterSource>>;clock?:()=>number;mode?:'strict'|'last-valid';
 /** Default false: the logical time is part of the cache key. True drops it, for rules that depend only on measurements and parameters. */timeIndependent?:boolean;
 solve?:(problem:SolverProblem,context:BindingContext)=>SolverProposal;fingerprint?:string;
}
export interface BindingSnapshot {kind:'constrain.binding';version:1;rules:Array<{name:string;enabled:boolean}>;pins:Record<string,PinAt>;drivers:Record<string,string>;yielded:string[];mode:'strict'|'last-valid';paused:boolean;held:boolean;pose:Record<string,Rect>|null}
export type BindingResult={ok:true;outcome:'applied'|'unchanged';revision?:number;placements?:Array<{id:string;rect:Rect}>;checked?:boolean;simulated?:boolean;pose?:unknown;hook?:unknown}|(SceneRejection&{rolledBack?:boolean});
export interface BindingEvaluation {ok:true;placements:Array<{id:string;rect:Rect}>;carried?:string[];degraded?:true;cause?:{reason:string;category:string;message:string}}
export interface BindingWatcher {readonly closed:boolean;dispose():void;[Symbol.dispose]():void}
export interface PlacementHookLike {pause?():void;resume?():void;freeze?():void;unfreeze?():void;detach():void}
export interface BindingStats {evaluations:number;solves:number;skipped:number;degraded:number;released:number;held:number;lastInvalidation:string[];cache:number}
/** A placement solver for ecmanim's hook with a lifecycle: named rules, pins, hold and release, observation, simulated edits, snapshots and idempotent disposal. */
export interface Binding {
 /** Pass this as `solver` to `attachPlacementHook`. */
 readonly solver:EcmanimSolver;readonly fingerprint:string;readonly disposed:boolean;readonly paused:boolean;readonly held:boolean;readonly mode:'strict'|'last-valid';readonly revision:number;
 readonly lastResult:unknown;readonly stats:BindingStats;
 readonly retained:{rules:number;pins:number;observers:number;cache:number;problem:number;hook:number;parameters:number};
 evaluate(problem:SolverProblem,options?:{time?:number}):BindingEvaluation|SceneRejection;
 /** Solve on a detached copy of the current rules: no cache, statistic, observer, pose or `lastResult` change; paused or held bindings still answer constrained values. */
 probe(problem:SolverProblem,options?:{time?:number}):BindingEvaluation|SceneRejection;
 hookOptions():{solver:EcmanimSolver;onResult:(result:unknown)=>void};
 attach(attachPlacementHook:(scene:any,options:any)=>PlacementHookLike,scene:unknown,options?:Record<string,unknown>):{ok:true;outcome:'applied';hook:PlacementHookLike}|SceneRejection;
 detach():{ok:true;outcome:'applied'|'unchanged'};
 pause():BindingResult;resume():BindingResult;hold():BindingResult;unhold():BindingResult;
 rule(name:string,rule:RuleBuilder|{build:RuleBuilder;enabled?:boolean}):BindingResult;replaceRule(name:string,rule:RuleBuilder|{build:RuleBuilder;enabled?:boolean}):BindingResult;
 removeRule(name:string):BindingResult;enable(name:string):BindingResult;disable(name:string):BindingResult;
 rules():Array<{name:string;enabled:boolean;driver:string|null}>;
 pin(id:string,at:PinAt):BindingResult;unpin(id:string):BindingResult;drive(rule:string,id:string):BindingResult;
 yield(ids:string|readonly string[]):BindingResult;reclaim(ids:string|readonly string[]):BindingResult;
 setParameter(name:string,value:ParameterSource):BindingResult;setMode(mode:'strict'|'last-valid'):BindingResult;
 invalidate():BindingResult;
 observe(select:string|readonly string[]|((id:string)=>boolean),callback:(changes:Array<{id:string;from:Rect|null;to:Rect}>)=>void):BindingWatcher;
 transaction(fn:(binding:Binding)=>void):BindingResult;simulate(fn:(binding:Binding)=>void):BindingResult;
 snapshot():BindingSnapshot;restore(snapshot:BindingSnapshot):BindingResult;
 dispose():void;[Symbol.dispose]():void;
}
export declare const createBinding:(options?:BindingOptions)=>Binding;

// --- Time-dependent parameters (constrain#37, prototype) ----------------------------------------------------------------------------------
export type EasingName='linear'|'easeIn'|'easeOut'|'easeInOut'|'cubicInOut'|'backOut'|'hold'|'step';
export interface Keyframe {t:number;value:number;/** Shapes the segment that starts here. */easing?:EasingName|((progress:number)=>number)}
export interface TrackOptions {extrapolate?:'clamp'|'reject'}
export interface Track {
 readonly start:number;readonly end:number;readonly duration:number;readonly extrapolate:'clamp'|'reject';readonly keyframes:ReadonlyArray<{t:number;value:number;easing?:EasingName|((progress:number)=>number)}>;
 sample(t:number,options?:{side?:'left'|'right'}):{ok:true;value:number;clamped?:boolean;jump?:boolean;t:number;side:'left'|'right';segment?:number}|SceneRejection;
 value(t:number,options?:{side?:'left'|'right'}):number;
 inverse(value:number,options?:{resolution?:number}):{ok:true;times:number[];intervals:Array<[number,number]>;ambiguous:boolean;note?:string}|SceneRejection;
 values(times:readonly number[],options?:{side?:'left'|'right'}):number[];
 reverse():Track;toJSON():{version:1;extrapolate:'clamp'|'reject';keyframes:unknown[]}|{portable:false};
}
export declare const createTrack:(keyframes:readonly Keyframe[],options?:TrackOptions)=>Track;
export declare const easings:Readonly<Record<EasingName,{f?:(progress:number)=>number;monotone:boolean;hold?:true;step?:true}>>;
export interface TimelineOptions {
 frame:Rect;safe?:Rect;space?:CoordinateSpace;items:readonly SceneMeasurement[];parameters?:Readonly<Record<string,ParameterSource>>;
 arrangements?:Readonly<Record<string,(scene:Scene,context:{params:Readonly<Record<string,number>>;time:number})=>RuleGroup|RuleGroup[]|undefined>>;
 schedule?:ReadonlyArray<{at:number;arrangement:string|null;transition?:{duration:number;easing?:EasingName|((progress:number)=>number)}}>;
}
export type TimelineSample=({ok:true;time:number;rects:Record<string,Rect>;arrangement:string|null;blend:number|null;from?:string|null;parameters?:Record<string,number>})|SceneRejection;
export interface Timeline {
 readonly tracks:Readonly<Record<string,{value(t:number):number}>>;readonly duration:number;
 evaluate(t:number,options?:{freezeParameters?:number}):TimelineSample;
 sample(times:readonly number[],options?:{signal?:AbortSignal;freezeParameters?:number}):{ok:true;samples:TimelineSample[]}|(SceneRejection&{samples:TimelineSample[]});
 jumpAt(t:number,options?:{epsilon?:number}):{ok:true;jump:number;continuous:boolean}|SceneRejection;
 interpolate(t0:number,t1:number,t:number,options?:{by?:string}):{ok:true;rects:Record<string,Rect>;weight:number}|SceneRejection;
 compare(t0:number,t1:number,options?:{samples?:number;by?:string;tolerance?:number}):{ok:true;max:number;exact:boolean;samples:Array<{t:number;deviation:number}>;note?:string}|SceneRejection;
}
/** Prototype: arrangements switched on a schedule over time-dependent parameters. Pure functions of time; the source is never mutated. */
export declare const createTimeline:(options:TimelineOptions)=>Timeline;

// --- Stable label motion (constrain#38) -------------------------------------------------------------------------------------------------
export interface MotionSample {time:number;labels:readonly LabelInput[];obstacles?:readonly PlaceObstacle[];/** Start a new shot: no continuity is carried across it. */cut?:boolean}
export interface MotionOptions {
 frame:Rect;safe?:Rect;space?:CoordinateSpace;samples:readonly MotionSample[];sides?:readonly Side[];gap?:number;offset?:number;
 strategy?:'frame-local'|'lookahead'|'sequence';window?:number;minDwell?:number;hysteresis?:number;
 weights?:Partial<Record<'displacement'|'sideSwitch'|'smooth'|'speed'|'dwell',number>>;
 /** Units per second and units per second squared. Speed is a soft cost; acceleration is reported only. */
 limits?:{speed?:number;acceleration?:number};maxCandidates?:number;holdOnInfeasible?:boolean;budget?:{solves?:number;ms?:number};signal?:AbortSignal;
}
export interface MotionMetrics {
 displacement:number;jitter:number;reversals:number;sideSwitches:number;overlapDuration:number;accelerationRms:number;
 perLabel:Record<string,{displacement:number;sideSwitches:number;reversals:number}>;
 limits:{speedExceeded:Array<{id:string;time:number;speed:number}>;accelerationExceeded:Array<{id:string;time:number;acceleration:number}>;speed:number|null;acceleration:number|null};
 objective?:number;runtimeMs?:number;solves?:number;candidates?:number;heapDelta?:number;truncatedSamples?:number;
}
export interface MotionSampleResult {time:number;status:'placed'|'cut'|'infeasible'|'skipped'|'empty';cut?:true;placements:Array<{id:string;rect:Rect;side:Side;held?:true}>;partial?:true;reason?:string;message?:string}
export type MotionPlan=({ok:true;strategy:string;samples:MotionSampleResult[];metrics:MotionMetrics;infeasible:number[];degraded?:true;fallback?:{reason:'budget-exhausted';after:number;note:string}})|(SceneRejection&{partial?:{samples:number}});
/** Plan label placements over timed samples: switch penalties, minimum dwell, bounded lookahead or the whole sequence, a budget and cancellation. */
export declare const planLabelMotion:(options:MotionOptions)=>MotionPlan;
export declare const measureMotion:(samples:ReadonlyArray<{time:number;cut?:boolean;status?:string;placements:ReadonlyArray<{id:string;rect:Rect;side?:Side}>}>,options?:{limits?:{speed?:number;acceleration?:number};obstaclesOf?:(index:number)=>ReadonlyArray<PlaceObstacle>})=>MotionMetrics;
/** A keyframe of a path. `gap` starts a new run after the object was absent; `cut` is a jump that holds the previous rectangle until `time`. */
export interface PathKey {time:number;rect:Rect;gap?:true;cut?:true}
export interface ClearanceOptions {
 paths:Readonly<Record<string,ReadonlyArray<PathKey>>>;obstacles?:ReadonlyArray<{id?:string;rect?:Rect;path?:ReadonlyArray<PathKey>}>;clearance?:number;frameRates?:readonly number[];
}
export type ClearanceReport=({
 ok:boolean;proof:'collision'|'clear-if-linear';note:string;
 continuous:{assumes:'linear-between-keyframes';collisions:Array<{a:string;b:string;from:number;to:number}>;clear:boolean;proof:string};
 sampled:Array<{fps:number;samples:number;minGap:number|null;collisions:Array<{a:string;b:string;time:number}>;seen:boolean}>;
})|SceneRejection;
/** Check paths between keyframes: sampling at frame rates is evidence, the exact segment test holds only if motion is linear between keyframes. */
export declare const checkClearance:(options:ClearanceOptions)=>ClearanceReport;
/** A plan's label paths as `{ id: [{ time, rect }] }`. */
export declare const motionPaths:(plan:MotionPlan)=>Record<string,PathKey[]>;

// --- Bake (constrain#39) ------------------------------------------------------------------------------------------------------------------
/** `gaps` and `cuts` index keys (after the first) that start a new run after the object was absent, or are a jump. The object exists from its first to its last key. */
export interface BakeTrack {times:number[];rects:Array<[number,number,number,number]>;gaps?:number[];cuts?:number[]}
export interface Bake {
 kind:'constrain.placement-bake';version:1;space:CoordinateSpace;
 source:{fingerprint:string;fonts?:unknown;camera?:unknown;[extra:string]:unknown};solver:{fingerprint:string;settings?:unknown;[extra:string]:unknown};
 mode:'frames'|'keyframes';interpolation:'linear'|'step';tolerance?:number;request:{times:number[]};ids:string[];tracks:Record<string,BakeTrack>;
 /** Kept apart from the samples: the only way back to procedural bindings. */
 authoring?:unknown;edits?:Array<{id:string;time:number;rect:Rect}>;merged?:number;
}
export interface BakeOptions {
 samples?:ReadonlyArray<{time:number;rects:Readonly<Record<string,Rect>>;cut?:boolean}>;times?:readonly number[];/** Times that are cuts (with `times`). */cuts?:readonly number[];solveAt?:(time:number)=>Readonly<Record<string,Rect>>|{ok:boolean;rects?:Readonly<Record<string,Rect>>;reason?:string;message?:string;category?:string};
 space?:CoordinateSpace;source:{fingerprint:string;fonts?:unknown;camera?:unknown};solver:{fingerprint:string;settings?:unknown};mode?:'frames'|'keyframes';tolerance?:number;
 interpolation?:'linear'|'step';authoring?:unknown;previous?:Bake;signal?:AbortSignal;
}
export type BakeResult={ok:true;bake:Bake}|(SceneRejection&{retained?:Bake});
export declare const bakePlacements:(options:BakeOptions)=>BakeResult;
export declare const checkBake:(input:unknown)=>{ok:true;bake:Bake}|SceneRejection;
export declare const migrateBake:(input:unknown)=>{ok:true;bake:Bake}|SceneRejection;
export interface BakedInputs {source?:{fingerprint?:string;fonts?:unknown;camera?:unknown};solver?:{fingerprint?:string;settings?:unknown};space?:CoordinateSpace}
export interface BakedTrack {
 readonly bake:Bake;readonly frames:number[];readonly ids:string[];readonly start:number;readonly end:number;readonly position:number;readonly paused:boolean;readonly stale:boolean;
 validate(inputs?:BakedInputs):{ok:true}|SceneRejection;invalidate(reason?:string):{ok:true};revalidate():{ok:true};
 /** Rectangles at `time`; an object that does not exist then is left out and named in `absent`. */
 at(time:number,ids?:readonly string[]):{ok:true;time:number;rects:Record<string,Rect>;absent?:string[]}|SceneRejection;
 frame(index:number):{ok:true;time:number;rects:Record<string,Rect>}|SceneRejection;
 step(frames?:number):{ok:true;time:number;rects:Record<string,Rect>;outcome?:'unchanged'}|SceneRejection;
 seek(time:number):{ok:true;time:number;rects:Record<string,Rect>}|SceneRejection;pause():{ok:true};resume():{ok:true};
 play(dt:number):{ok:true;time:number;rects:Record<string,Rect>;outcome?:'unchanged'}|SceneRejection;
 apply(time:number,io:{write(id:string,rect:Rect):void;measure?(id:string):Rect|null|undefined}):{ok:true;outcome:'applied'|'unchanged';applied:string[];rects:Record<string,Rect>;absent?:string[]}|SceneRejection;
 forget():void;
}
/** Replay a bake with no solver. Throws a TypeError (with `reason`) for data that is not a bake. */
export declare const createBakedTrack:(bake:Bake,options?:{inputs?:BakedInputs})=>BakedTrack;
export declare const mergeBakes:(bakes:readonly Bake[])=>{ok:true;bake:Bake}|SceneRejection;
export declare const editBake:(bake:Bake,edit:{id:string;time:number;rect:Rect})=>{ok:true;bake:Bake}|SceneRejection;
export declare const unbake:(bake:Bake)=>{ok:true;authoring:unknown;discarded:Array<{id:string;time:number;rect:Rect}>;source:Bake['source'];solver:Bake['solver']}|SceneRejection;
/** Hand edits are listed as `discarded`, or re-applied with `keepEdits`. */
export declare const rebake:(bake:Bake,options?:Partial<BakeOptions>&{keepEdits?:boolean})=>(BakeResult&{discarded?:Array<{id:string;time:number;rect:Rect}>});
export interface BakeComparison {ok:boolean;max:number;tolerance:number;perId:Record<string,number>;probes:number;violations:Array<{id:string;time:number;kind:'keyframe'|'intermediate';deviation?:number;reason?:'missing'}>;intermediate:number}
export declare const compareBake:(bake:Bake,procedural:(time:number)=>Readonly<Record<string,Rect>>|{ok?:boolean;rects:Readonly<Record<string,Rect>>},options?:{tolerance?:number;baked?:(time:number)=>Readonly<Record<string,Rect>>|{rects:Readonly<Record<string,Rect>>};times?:readonly number[]})=>BakeComparison|SceneRejection;
export interface BakeStore {readonly current:Bake|null;bake(options:BakeOptions):BakeResult;rebake(options?:Partial<BakeOptions>&{keepEdits?:boolean}):BakeResult&{discarded?:Array<{id:string;time:number;rect:Rect}>};clear():void}
export declare const createBakeStore:()=>BakeStore;
export declare const bakeBinding:(binding:Binding,options:{times:readonly number[];problemAt:(time:number)=>SolverProblem;source:BakeOptions['source'];mode?:'frames'|'keyframes';tolerance?:number;signal?:AbortSignal;previous?:Bake})=>BakeResult;
export declare const restoreBinding:(binding:Binding,bake:Bake)=>{ok:true;outcome:'applied';discarded:unknown[]}|SceneRejection;
