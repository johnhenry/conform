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
export type SceneReason=FailureCode|'space-mismatch'|'degenerate-size'|'nested-targets'|'duplicate-id'|'unsupported-geometry'|'size-changed'|'unknown-target'|'stale-measurement'|'metric-unavailable'|'anchor-unavailable'|'unknown-anchor'|'budget-exhausted'|'plan-rejected'|'apply-failed'|'solver-threw';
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
 order?:'anchor'|'fixed'|'flexible';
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
