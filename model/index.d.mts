/// <reference lib="esnext.disposable" />
export {};

/** A position. Numbers are canvas coordinates; Expression is a symbolic coordinate. */
export interface Point<T=number> {x:T;y:T}
/** Dimensions. Use Size for bounds and Partial<Size> for resize patches. */
export interface Size<T=number> {width:T;height:T}
/** A position and dimensions. Numeric input never accepts CSS lengths. */
export interface Rect<T=number> extends Point<T>,Size<T> {}
/** A label for the space a rectangle is measured in. Layouts are the `container` space: top-left origin, Y down, solver units. Constrain never reads it. */
export interface CoordinateSpace {name:string;units:string;origin:'top-left'|'center'|(string&{});yAxis:'down'|'up'}
/** Common operations on symbolic values. Read the result with model.value(expr). */
export interface Expression {
 /** Add a constant or a reference from this model. @example left.plus(12) */
 plus(value:Operand):this;
 /** Subtract a constant or reference. @example end.minus(start) */
 minus(value:Operand):this;
 /** Scale by a constant. Editable factors require nonlinear(). */
 times(value:number):this;
 /** Divide by a nonzero constant. Editable divisors require nonlinear(). */
 dividedBy(value:number):this;
 /** Reverse the sign without modifying the original expression. */
 negated():this;
}

/** Available on scalar models constructed with the nonlinear adapter. */
export interface NonlinearExpression extends Expression {
 /** Multiply by a number or a same-model expression. @example width.times(height) */
 times(value:number|NonlinearExpression):this;
 /** A zero divisor can cause a domain failure. */
 dividedBy(value:number|NonlinearExpression):this;
 /** Square the value. The initial sign can affect inverse edits. */
 squared():this;
 /** Principal square root. Negative inputs are outside its domain. */
 sqrt():this;
 /** Absolute value on the current local branch. */
 abs():this;
}

/** Numeric leaves, up to the scalar model's eight-segment runtime limit. */
export type NumericPath<T,Depth extends 0[]=[]>=string extends keyof T ? string :
 Depth['length'] extends 8 ? never : {
  [K in keyof T & string]: T[K] extends number ? K :
    T[K] extends object ? `${K}.${NumericPath<T[K],[...Depth,0]>}` : never
 }[keyof T & string];

/** Read-only Rect<Expression> plus derived edges and centers. Deleting the object invalidates it. */
export interface ObjectReference extends Readonly<Rect<Expression>> {readonly left:Expression;readonly top:Expression;readonly right:Expression;readonly bottom:Expression;readonly centerX:Expression;readonly centerY:Expression}
export type Target<Name extends string=string>=Name|Rect|ObjectReference;
export type Strength='required'|'strong'|'medium'|'weak';
export interface Preference {name?:string;strength?:Strength;weight?:number}
declare const descriptor:unique symbol;
/** Opaque rule builder output. Install the original with add or replace. Inspect model.rules for stored data. */
export interface Rule {readonly [descriptor]:true}
export type RuleGroup=Rule|readonly RuleGroup[];
export interface Handle {readonly ids:readonly string[]}
export interface ExpressionTree {op:string;args:(ExpressionTree|SerializedExpression)[]}
export interface SerializedExpression {tree?:ExpressionTree;constant:number;terms:Record<string,number>}
export interface StoredRule {name?:string;disabled?:boolean;id:string;type:'share'|'distribute'|'equal'|'atLeast'|'atMost';expressions:SerializedExpression[];strength:Strength;weight:number;total?:SerializedExpression;min?:number[];max?:number[]|null;ratio?:number[]}
export interface Snapshot<Name extends string=string> {version:2;kind?:'layout';width:number;height:number;inset:number;minSize:number;nodes:Array<Rect&{id:Name}>;rules:StoredRule[]}
/** What a request did. A rejected request changed nothing. */
export type EditOutcome='applied'|'adjusted'|'unchanged'|'rejected';
/** Stable machine-readable reason a request was rejected. Messages may change; codes do not. */
export type FailureCode='invalid-input'|'unknown-target'|'foreign-reference'|'unknown-rule'|'limit-exceeded'|'infeasible'|'domain'|'duplicate-id'|'unresolved';
/** One requested edit target beside the value the solver accepted. `path` is null when no owned path names the expression. */
export interface EditEffect {path:string|null;requested:number;accepted:number}
/** A rule that holds up the request: required rules and stored IDs, with the name when one was given. */
export interface ConflictRule {id:string;name?:string;type:StoredRule['type'];strength:Strength}
/** A built-in limit that no rule created. */
export type ConflictBound={kind:'bound';path:string;min?:number;max?:number}|{kind:'container';width:number;height:number}|{kind:'inset';value:number}|{kind:'minSize';value:number};
/** Anything that kept an edit from reaching its target. */
export type LimitReference={kind:'rule';id:string;name?:string}|ConflictBound;
/** An irreducible set of required rules, plus the built-in limits that matter, that cannot all hold at once. `minimal: true` means irreducible (drop any listed rule and the rest can hold), not smallest and not unique. `bounds` are the built-in limits that resolve the conflict when relaxed on their own. */
export interface ConflictExplanation {kind:'infeasible';minimal:true;rules:ConflictRule[];bounds:ConflictBound[];edits:Array<{path:string|null;requested:number}>}
/** Opt-in extras for simulate and transaction. `name` labels the undo step and is ignored by simulate. */
export interface TransactionOptions {name?:string;context?:boolean;diagnose?:boolean}
export type ContextOptions=TransactionOptions&{context:true};
/** An accepted request. `outcome` says whether it was applied, adjusted by the solver or unchanged. */
export interface Succeeded<V> {ok:true;outcome:Exclude<EditOutcome,'rejected'>;values:V;edits:EditEffect[];handle?:Handle;change?:Change}
/** Add the change summary that `{context:true}` guarantees on an accepted call. */
export type WithChange<R>=R extends {ok:true}?R&{change:Change}:R;
/** A rejected request. Accepted state and history are untouched; `values` repeats them. `reason` is the stable machine code; `category` is the coarse class shared with Window Algebra and ecmanim (`invalid`, `missing`, `conflict`, `failed`); `detail` is optional structured data; `message` is human text that may change. */
export interface Rejected<V,C extends string,D=never> {ok:false;outcome:'rejected';reason:FailureCode;category:C;message:string;detail?:Record<string,unknown>;values:V;draft?:D;conflict?:ConflictExplanation|null}
export type EditAnchor='left'|'right'|'top'|'bottom'|'centerX'|'centerY'|'width'|'height';
/** Temporary preferences for one layout edit or gesture. They are never stored. */
export interface EditIntent {preserve?:EditAnchor|readonly EditAnchor[];aspect?:true|number;axis?:'x'|'y'}
/** An edit key an `axis` lock dropped from the patch, with the value that was asked for. */
export interface IgnoredEdit {path:string;requested:number}
/** One preference beside the value the layout accepted. `honored` is false when something stronger forced a different value. */
export interface IntentEffect {path:string;preferred:number;accepted:number;honored:boolean}
export type Result<Name extends string=string>=(Succeeded<Record<Name,Rect>>&{intent?:IntentEffect[];ignored?:IgnoredEdit[]})|Rejected<Record<Name,Rect>,'invalid'|'missing'|'conflict',Snapshot>;
export type AddResult<Name extends string=string>=Extract<Result<Name>,{ok:true}>&{handle:Handle}|Extract<Result<Name>,{ok:false}>;
export interface Gesture<P=Partial<Rect>,R=Result,O=never> {[Symbol.dispose]():void;update(patch:P,options?:O):R;commit():R;cancel():R}
export type PathGesture<S extends string,P,R,O=never>=string extends S?Gesture<number,R>|Gesture<P,R,O>:S extends `${string}.${string}`?Gesture<number,R,O>:Gesture<P,R,O>;
/** How much undo history a model keeps. Omit or `true` keeps 100 steps, `false` keeps none (no undo, redo or step list), `{limit}` keeps up to that many (1 to 1000), dropping the oldest. */
export type HistorySetting=boolean|{limit:number};
/** What kind of change a history step was: the mutation's name, or `transaction` or `gesture` for grouped steps. */
export type StepKind='edit'|'add'|'remove'|'replace'|'enable'|'disable'|'toggle'|'clear'|'resize'|'addObject'|'deleteObject'|'reset'|'transaction'|'gesture'|'unknown';
/** Coarse class of what a step changed. A step can have several: `edit` values, `rule` set, `object` set or canvas, `reset`. */
export type StepCategory='edit'|'rule'|'object'|'reset';
/** Immutable description of one undo or redo step, recorded when the step is committed. `paths` are the values that moved plus the edit targets; `rules` are the IDs it added, removed, replaced, enabled or disabled. */
export interface HistoryStep {readonly kind:StepKind;readonly label:string|null;readonly paths:readonly string[];readonly rules:readonly string[];readonly categories:readonly StepCategory[]}
/** A declarative step filter. Every key given must match: `label` and `kind` exactly; `path`, `category` and `rule` must be among the step's. */
export interface StepMatch {label?:string;kind?:StepKind;path?:string;category?:StepCategory;rule?:string}
/** Choose steps by predicate or by StepMatch. Undo goes back through the nearest matching step and takes every step on the way; redo goes forward through the next match the same way. */
export type StepFilter=((step:HistoryStep)=>boolean)|StepMatch;
/** Options for undo and redo. Without `where` they move one step. */
export interface TravelOptions {where?:StepFilter}
/** The undo and redo steps, each in the order undo or redo would reach them (next first). */
export interface HistoryView {readonly undo:readonly HistoryStep[];readonly redo:readonly HistoryStep[]}
/** Decide when a watcher runs: call the task you are given now or later. A scheduler may call it synchronously, on a frame or after a timer; it must eventually run the latest task it received. */
export type ScheduleTask=(task:()=>void)=>unknown;
/** Opt in to deferred delivery for subscribe and observe. */
export interface WatchOptions {schedule?:ScheduleTask}
/** What subscribe returns: call it to stop watching. With a schedule it also exposes `flush` and `cancel`. */
export interface Unsubscribe {():void;flush():void;cancel():void;readonly pending:boolean;readonly closed:boolean}
/** What observe returns: a disposable watcher. `dispose` and `[Symbol.dispose]` stop it; `flush` delivers a pending change now; `cancel` drops it. */
export interface Watch extends Disposable {dispose():void;flush():void;cancel():void;readonly pending:boolean;readonly closed:boolean}
/** A scheduler that runs every distinct queued task once on the next animation frame (a 16 ms timer outside browsers). */
export interface FrameScheduler {(task:()=>void):void;cancel():void;flush():void}
export interface InspectedRule extends StoredRule {residual:number|null;active:boolean;satisfied:boolean|null}
export interface Lifecycle<V,R,M,Path extends string=string,E extends Expression=Expression> {
 /** Detached rule descriptors, including disabled rules. */
 readonly rules:StoredRule[];
 readonly canReset:boolean;
 readonly undoLabel:string|null;
 readonly redoLabel:string|null;
 /** Read the accepted value and rules involving this target. */
 inspect(target:Path|E):{value:number;constraints:InspectedRule[]};
 /** Inspect constraints involving a path or owned reference. */
 rulesFor(target:Path|E):InspectedRule[];
 /** Resolve numeric leaf paths in the given order. */
 variables(paths:readonly Path[]):E[];
 has(handle:Handle|string):boolean;toggle(handle:Handle|string):R;clear():R;clearHistory():void;
 /** True when the accepted state or rules differ from the last save point (construction, or the last markSaved). Needs no history. */
 readonly dirty:boolean;
 /** Make the current accepted state the save point that `dirty` compares against. */
 markSaved():void;
 /** The recorded steps as immutable metadata, next-to-undo and next-to-redo first. Reading it never changes anything. */
 readonly history:HistoryView;
 /** Whether an undo step matching the filter exists. */
 canUndoWhere(where:StepFilter):boolean;
 /** Whether a redo step matching the filter exists. */
 canRedoWhere(where:StepFilter):boolean;
 /** Watch accepted changes. Call the returned function to unsubscribe. With `schedule` a burst becomes one delivery of the latest value, with the previously delivered value second. */
 subscribe(listener:(values:V,previous:V)=>void,options?:WatchOptions):Unsubscribe;
 subscribe(target:Path|E,listener:(value:number|undefined,previous:number|undefined)=>void,options?:WatchOptions):Unsubscribe;
 /** Subscribe until the disposable leaves scope. @example using watch = model.observe(render) */
 observe(listener:(values:V,previous:V)=>void,options?:WatchOptions):Watch;
 observe(target:Path|E,listener:(value:number|undefined,previous:number|undefined)=>void,options?:WatchOptions):Watch;
 /** Group mutations into one undo step. Failed changes roll back the group. Pass context to attach a change summary, or diagnose to explain an infeasible failure (the same cost as explainConflict). When a callback edits one path more than once, only the last edit of that path decides `adjusted`. */
 transaction(fn:(model:M)=>unknown,options:ContextOptions):WithChange<R>;
 transaction(fn:(model:M)=>unknown,options?:TransactionOptions):R;
 /** Run the same callback as transaction in a staging area and always roll back. Never commits values, rules, handles, history, diagnostics or notifications. External side effects still happen. @example model.simulate(m => m.edit(x, 2)) */
 simulate(fn:(model:M)=>unknown,options:ContextOptions):WithChange<R>;
 simulate(fn:(model:M)=>unknown,options?:TransactionOptions):R;
 enable(handle:Handle|string):R;disable(handle:Handle|string):R;reset():R;clone():M;
 /** Compare the latest requested value to the accepted value and limiting rules. */
 explain(target:Path|E):{requested:number|null;accepted:number;limitedBy:string[];limits:LimitReference[]};
 /** Explain the latest infeasible rejection: an irreducible set of required rules and the built-in limits involved. Null when the latest mutation was not an affine conflict, and after any later accepted mutation, undo, redo, reset or rejected transaction. Costs one solve to confirm, one per enabled required rule and one per built-in limit. */
 explainConflict():ConflictExplanation|null;
}
export type LayoutPath<Name extends string>=`${Name|'container'}.${keyof ObjectReference}`;
export interface Layout<Name extends string=string> extends Lifecycle<Record<Name,Rect>,Result<Name>,Layout<Name>,LayoutPath<Name>> {
 /** Object references by initial name. Use container for canvas bounds. */
 readonly refs:Readonly<Record<Name,ObjectReference>>;
 /** Resolve a rect coordinate or derived edge. @example layout.variable('photo.right') */
 variable(path:LayoutPath<Name>):Expression;
 value(target:Expression|number|LayoutPath<Name>):number;
 object(target:Target<Name>):ObjectReference;
 readonly container:ObjectReference;
 readonly values:Record<Name,Rect>;
 readonly snapshot:Snapshot<Name>;
 readonly canUndo:boolean;
 readonly canRedo:boolean;
 /** Solve a rule group atomically. A successful result includes a handle. */
 add(...rules:RuleGroup[]):AddResult<Name>;
 remove(handle:Handle|string):Result<Name>;
 replace(handle:Handle|string,...rules:RuleGroup[]):AddResult<Name>;
 /** Suggest a patch to a rect. Check the returned accepted values. */
 edit(target:Target<Name>,patch:Partial<Rect>,intent?:EditIntent):Result<Name>;
 edit(target:Expression|LayoutPath<Name>,value:number,intent?:EditIntent):Result<Name>;
 resize(bounds:Partial<Size>):Result<Name>;
 /** For changing membership, create the layout with a string name parameter. */
 addObject(name:string,rect:Rect):Result<Name>;
 deleteObject(target:Target<Name>):Result<Name>;
 beginEdit(target:Expression,intent?:EditIntent):Gesture<number,Result<Name>,EditIntent>;
 beginEdit<S extends Name|LayoutPath<Name>>(target:S,intent?:EditIntent):PathGesture<S,Partial<Rect>,Result<Name>,EditIntent>;
 beginEdit(target:Rect|ObjectReference,intent?:EditIntent):Gesture<Partial<Rect>,Result<Name>,EditIntent>;
 undo(options?:TravelOptions):Result<Name>;
 redo(options?:TravelOptions):Result<Name>;
}
/** Create bounded rectangles. Use createLayout<string> for dynamic membership.
 * @example createLayout({bounds:{width:400,height:300},objects:{photo}})
 */
export const createLayout:(<Name extends string>(options:{bounds:Size;objects:Record<Name,Rect>;inset?:number;minSize?:number;history?:HistorySetting})=>Layout<Name>) & {from:<N extends string>(snapshot:Snapshot<N>,options?:{history?:HistorySetting})=>Layout<N>};
/** Make every expression in the array equal. This covers equal dimensions, aligned edges/centers, and cross-axis equality.
 * @example layout.add(share([photo.right, caption.right]));
 */
export const share:(values:Inputs,options?:Preference)=>Rule;
/** Require the expression sum to equal total and enforce member bounds. Prefer adjacent values divided by their ratios to agree. Ratios are soft preferences, not mandatory proportions. */
export const distribute:(values:Inputs,options:{name?:string;total:Expression|number;min?:number|readonly number[];max?:number|readonly number[];ratio?:readonly number[];strength?:Exclude<Strength,'required'>;weight?:number})=>Rule;
/** Declare a = b as a rule. Add the rule to a model to solve it.
 * @example layout.add(equal(caption.left, photo.right.plus(24)));
 */
export const equal:(a:Expression|number,b:Expression|number,options?:Preference)=>Rule;
/** Declare a ≥ b as a rule. Add the rule to a model to solve it.
 * @example layout.add(atLeast(caption.left, photo.right.plus(24)));
 */
export const atLeast:typeof equal;
/** Declare a ≤ b as a rule. Add the rule to a model to solve it.
 * @example layout.add(atMost(caption.left, photo.right.plus(24)));
 */
export const atMost:typeof equal;

/** Widen constant initial values so later edits have type number. */
export type Editable<T>=T extends number?number:{-readonly [K in keyof T]:Editable<T[K]>};
export type NumericValues = {[key:string]:number|NumericValues};
export type ScalarResult<T=NumericValues>=Succeeded<T>|Rejected<T,'invalid'|'missing'|'conflict'|'failed'>;
export type ScalarAddResult<T=NumericValues>=Extract<ScalarResult<T>,{ok:true}>&{handle:Handle}|Extract<ScalarResult<T>,{ok:false}>;
export interface ScalarGesture<T=NumericValues> extends Gesture<number,ScalarResult<T>> {}
export type References<T,E extends Expression=Expression> = T extends number ? E : {readonly [K in keyof T]-?:References<T[K],E>};
type Limits={min?:number;max?:number};
export type ScalarSnapshot<T,E extends Expression=Expression>={
 version:1;kind:'scalars';values:T;bounds:Record<string,Limits>;rules:StoredRule[]
} & (E extends NonlinearExpression ? {solver:'nonlinear'} : {solver?:never});
export interface ScalarModel<T=NumericValues,E extends Expression=Expression> extends Lifecycle<T,ScalarResult<T>,ScalarModel<T,E>,NumericPath<T>,E>{
 /** Nested references follow the original numeric values. */
 readonly refs:References<T,E>;
 /** Resolve a numeric leaf. @example model.variable('clip.duration') */
 variable(path:NumericPath<T>):E;
 /** Evaluate a path, reference or computed expression at the accepted state. */
 value(target:NumericPath<T>|E|number):number;
 readonly values:T;
 readonly snapshot:ScalarSnapshot<T,E>;
 readonly canUndo:boolean;
 readonly canRedo:boolean;
 /** Add rules atomically. Check ok before using the returned handle. */
 add(...rules:RuleGroup[]):ScalarAddResult<T>;
 remove(handle:Handle|string):ScalarResult<T>;
 replace(handle:Handle|string,...rules:RuleGroup[]):ScalarAddResult<T>;
 /** Suggest a value. Required rules may limit the accepted edit. */
 edit(target:NumericPath<T>|E,value:number):ScalarResult<T>;
 /** Start a gesture. Commit once or cancel to restore the initial values. */
 beginEdit(target:NumericPath<T>|E):ScalarGesture<T>;
 undo(options?:TravelOptions):ScalarResult<T>;
 redo(options?:TravelOptions):ScalarResult<T>;
}
export interface ModelOptions<T=NumericValues> {
 solver?:NonlinearSolver;
 bounds?:Partial<Record<NumericPath<T>,Limits>>;
 history?:HistorySetting;
}
/** Restore saved scalar values and rules with the same solver as the snapshot. */
type Restore={
 <T extends NumericValues>(snapshot:ScalarSnapshot<T>,options?:{solver?:undefined;history?:HistorySetting}):ScalarModel<T>;
 <T extends NumericValues>(snapshot:ScalarSnapshot<T,NonlinearExpression>,options:{solver:NonlinearSolver;history?:HistorySetting}):ScalarModel<T,NonlinearExpression>;
};
/** Construct a scalar model with explicit values and settings. */
export const createModel:{
 <T extends NumericValues>(options:ModelOptions<NoInfer<T>>&{values:T;solver:NonlinearSolver}):ScalarModel<Editable<T>,NonlinearExpression>;
 <T extends NumericValues>(options:ModelOptions<NoInfer<T>>&{values:T}):ScalarModel<Editable<T>>;
 from:Restore;
};
/** Keep editable numbers in sync. Pass solver: nonlinear() for variable products.
 * @example const model = constrain({start:0, end:10})
 */
export const constrain:{
 <T extends NumericValues>(values:T,options:ModelOptions<NoInfer<T>>&{solver:NonlinearSolver}):ScalarModel<Editable<T>,NonlinearExpression>;
 <T extends NumericValues>(values:T,options?:ModelOptions<NoInfer<T>>):ScalarModel<Editable<T>>;
 from:Restore;
};
/** Run each distinct queued task once on the next animation frame, or after 16 ms outside a browser. Pass it as `schedule` to subscribe or observe. It reads no DOM. Pass `requestFrame` and `cancelFrame` to drive it yourself.
 * @example model.subscribe(render,{schedule:createFrameScheduler()});
 */
export const createFrameScheduler:<H=unknown>(requestFrame?:(run:()=>void)=>H,cancelFrame?:(handle:H)=>void)=>FrameScheduler;
/** Sum a collection without losing the solver capability. */
export const sum:Aggregate;
export interface OKLCH {lightness:number;chroma:number;hue:number;alpha?:number}
export interface ColorReference {readonly lightness:Expression;readonly chroma:Expression;readonly hue:Expression;readonly alpha:Expression}
export type PaletteValues<Name extends string=string>=Record<Name,Required<OKLCH>>;
export type ColorTarget<Name extends string=string>=Name|OKLCH|ColorReference;
export type ColorPath<Name extends string>=`${Name}.${keyof OKLCH}`;
type ColorResult<N extends string>=ScalarResult<PaletteValues<N>>;
type PaletteSnapshot<N extends string>=Omit<ScalarSnapshot<PaletteValues<N>>,'kind'>&{kind:'palette';gamut:'srgb'|'css'};
export interface Palette<N extends string=string> extends Omit<ScalarModel<PaletteValues<N>>,'edit'|'beginEdit'|'snapshot'|'variable'|'value'|keyof Lifecycle<unknown,unknown,unknown>>, Lifecycle<PaletteValues<N>,ColorResult<N>,Palette<N>,ColorPath<N>>{
 readonly snapshot:PaletteSnapshot<N>;
 variable(path:ColorPath<N>):Expression;
 value(target:ColorPath<N>|Expression|number):number;
 edit(target:ColorPath<N>|Expression,value:number):ColorResult<N>;
 /** Patch multiple channels in one solve. Check ok for gamut rejection. */
 edit(target:ColorTarget<N>,patch:Partial<OKLCH>):ColorResult<N>;
 beginEdit(target:Expression):ScalarGesture<PaletteValues<N>>;
 beginEdit<S extends N|ColorPath<N>>(target:S):PathGesture<S,Partial<OKLCH>,ColorResult<N>>;
 beginEdit(target:OKLCH|ColorReference):Gesture<Partial<OKLCH>,ColorResult<N>>;
 color(target:ColorTarget<N>):ColorReference;
 /** Serialize an accepted color for CSS. @example palette.css('brand') */
 css(target:ColorTarget<N>):string;
 readonly gamut:'srgb'|'css';
}
/** Create named OKLCH colors. Missing alpha defaults to 1. */
export const createPalette:{
 <N extends string>(options:{colors:Record<N,OKLCH>;gamut?:'srgb'|'css';history?:HistorySetting}):Palette<N>;
 from:<N extends string>(snapshot:PaletteSnapshot<N>,options?:{history?:HistorySetting})=>Palette<N>;
};

export type SnapshotKind='layout'|'scalars'|'palette';
/** Reasons a snapshot can be refused. Each function reports only its own subset (see the failure types below). */
export type SnapshotFailureReason='malformed'|'unknown-kind'|'unsupported-version'|'future-version'|'missing-solver'|'solver-mismatch'|'restore-failed'|'incompatible-kind';
export type MigrateFailureReason='malformed'|'unknown-kind'|'unsupported-version'|'future-version';
export type CheckFailureReason=MigrateFailureReason|'missing-solver'|'solver-mismatch';
export type RestoreFailureReason=CheckFailureReason|'restore-failed';
export type DiffFailureReason=MigrateFailureReason|'incompatible-kind';
/** Extra capability a saved model needs before it can be restored. */
export interface SnapshotRequirements {solver:'nonlinear'|null}
/** A snapshot that cannot be used. `path` points at the first malformed field. */
export type FailureCategory='invalid'|'missing'|'conflict'|'failed';
export interface SnapshotFailure<R extends SnapshotFailureReason=SnapshotFailureReason> {ok:false;reason:R;category:FailureCategory;message:string;detail?:Record<string,unknown>;path?:string;kind?:SnapshotKind;version?:number;requires?:SnapshotRequirements}
/** A snapshot this library can read. `migrated` is true when it came from an older version. */
export interface SnapshotReport {ok:true;kind:SnapshotKind;from:number;to:number;migrated:boolean;requires:SnapshotRequirements}
export type MigratedSnapshot=SnapshotReport&({kind:'layout';snapshot:Snapshot}|{kind:'scalars';snapshot:ScalarSnapshot<NumericValues>}|{kind:'palette';snapshot:PaletteSnapshot<string>});
export type RestoredSnapshot=SnapshotReport&({kind:'layout';model:Layout}|{kind:'scalars';model:ScalarModel<NumericValues>|ScalarModel<NumericValues,NonlinearExpression>}|{kind:'palette';model:Palette});
/** Validate a saved model and report compatibility, solver needs and migration without building a model. */
export const checkSnapshot:(input:unknown,options?:{solver?:NonlinearSolver})=>SnapshotReport|SnapshotFailure<CheckFailureReason>;
/** Upgrade a saved model to the current format. The input is never mutated and the result is a detached copy. */
export const migrateSnapshot:(input:unknown)=>MigratedSnapshot|SnapshotFailure<MigrateFailureReason>;
/** Validate, migrate and restore without throwing on bad data. Failure leaves any live model untouched. */
export const restoreSnapshot:(input:unknown,options?:{solver?:NonlinearSolver;history?:HistorySetting})=>RestoredSnapshot|SnapshotFailure<RestoreFailureReason>;
export interface ValueChange {path:string;change:'added'|'removed'|'changed';before:number|null;after:number|null}
export interface BoundChange {path:string;before:Limits|null;after:Limits|null}
export interface SettingChange {key:string;before:string|number|null;after:string|number|null}
export interface RuleChange {id:string;fields:string[];before:StoredRule;after:StoredRule}
export interface RuleDiff {added:StoredRule[];removed:StoredRule[];changed:RuleChange[];enabled:string[];disabled:string[]}
/** What differs between two snapshots of one model kind. Ordered, detached and free of any claim about intent. */
export interface SnapshotDiff {kind:SnapshotKind;empty:boolean;paths:string[];values:ValueChange[];bounds:BoundChange[];settings:SettingChange[];rules:RuleDiff}
/** Compare two saved models of the same kind. Older supported versions are migrated first. */
export const diffSnapshots:(before:unknown,after:unknown,options?:{tolerance?:number})=>{ok:true;diff:SnapshotDiff}|SnapshotFailure<DiffFailureReason>;
export interface ContributingRule {id:string;name?:string}
export interface RuleReplacement {removed:string[];added:string[]}
/** What the callback asked for beside what changed. Built from the calls made, never from two snapshots. */
export interface EditContext {requested:string[];adjusted:string[];affected:string[];rules:ContributingRule[];replacements:RuleReplacement[]}
/** A change summary: the snapshot diff plus the edit context. Present only when `context: true` was requested (the overloads then make it non-optional). */
export interface Change {diff:SnapshotDiff;context:EditContext}

declare const backend:unique symbol;
/** Opaque adapter returned by nonlinear() from @johnhenry/constrain/nonlinear. */
export interface NonlinearSolver {readonly kind:'nonlinear';readonly [backend]:true}
export type Operand=Expression|number;
export type Inputs=readonly Operand[];
type NonlinearInput=NonlinearExpression|number;
type OutputOf<V>=Extract<V,Expression> extends never ? Expression :
 Extract<V,Expression> extends NonlinearExpression ? NonlinearExpression : Expression;
type Aggregate=<V extends Operand>(values:readonly V[])=>OutputOf<V>;
type LocalAggregate=<V extends NonlinearInput>(values:readonly V[])=>OutputOf<V>;
/** Compute the arithmetic mean.
 * @example average([left,right])
 */
export const average:Aggregate;
type OneFactor<T extends readonly Operand[]>=T extends readonly [infer H,...infer R extends Operand[]]
 ? H extends number ? OneFactor<R> : R extends number[] ? true : false
 : T extends readonly number[] ? true : false;
/** Multiply constants and one affine factor, or any number of nonlinear factors. */
export const product:{
 <V extends NonlinearInput>(values:readonly V[]):OutputOf<V>;
 <const T extends readonly Operand[]>(values:T & (OneFactor<T> extends true ? unknown : never)):Expression;
};
/** Use the smallest current value. Ties use the first branch.
 * @example min([a,b])
 */
export const min:LocalAggregate;
/** Use the largest current value. Ties use the first branch.
 * @example max([a,b])
 */
export const max:LocalAggregate;
/** Compute the Euclidean norm.
 * @example hypot([x,y])
 */
export const hypot:LocalAggregate;
/** Limit a value to an inclusive interval. Reversed bounds cause domain failure.
 * @example clamp(volume,0,100)
 */
export const clamp:<A extends NonlinearInput,B extends NonlinearInput,C extends NonlinearInput>(value:A,lo:B,hi:C)=>OutputOf<A|B|C>;
/** Sum scaled values without normalizing.
 * @example weightedSum([x,y],[2,-1])
 */
export const weightedSum:<V extends Operand>(values:readonly V[],weights:readonly number[])=>OutputOf<V>;
/** Divide a weighted sum by the weight total.
 * @example weightedAverage([x,y],[1,3])
 */
export const weightedAverage:typeof weightedSum;
/** Interpolate from a to b. Values outside 0–1 extrapolate.
 * @example lerp(start,end,0.75)
 */
export const lerp:<A extends Operand,B extends Operand>(a:A,b:B,t:number)=>OutputOf<A|B>;
/** Apply inclusive lower and upper bounds.
 * @example between(volume,0,100)
 */
export const between:(value:Operand,lo:Operand,hi:Operand,options?:Preference)=>Rule[];
/** Keep the absolute difference within tolerance.
 * @example within(start,cue,0.2)
 */
export const within:(a:Operand,b:Operand,tolerance:number,options?:Preference)=>Rule[];
/** Require successive values to increase by at least gap.
 * @example ordered(markers,{gap:2})
 */
export const ordered:(values:Inputs,options?:Preference&{gap?:number})=>Rule[];
/** Set every consecutive difference to gap.
 * @example spaced(markers,10)
 */
export const spaced:(values:Inputs,gap:Operand,options?:Preference)=>Rule[];
/** Share consecutive differences. Add ordered for minimum separation.
 * @example evenlySpaced([start,mid,end])
 */
export const evenlySpaced:(values:Inputs,options?:Preference)=>Rule;
/** Maintain relative sizes without fixing a total.
 * @example proportional([a,b],[1,3])
 */
export const proportional:(values:Inputs,ratios:readonly number[],options?:Preference)=>Rule[];
/** Place two values symmetrically around a center.
 * @example mirror(left,right,center)
 */
export const mirror:(a:Operand,b:Operand,center:Operand,options?:Preference)=>Rule;
/** Require the sum to equal an amount.
 * @example total(parts,100)
 */
export const total:(values:Inputs,amount:Operand,options?:Preference)=>Rule;
export type SoftPreference=Omit<Preference,'strength'>&{strength?:Exclude<Strength,'required'>};
/** Apply preferences to one or more rules and nested groups. Distribution still enforces its total and bounds.
 * @example prefer(equal(x, 10), equal(y, 20), { strength: 'medium' })
 */
export const prefer:{
 <T extends RuleGroup>(rule:T,options?:SoftPreference):T extends Rule?Rule:Rule[];
 (first:RuleGroup,second:RuleGroup,...rest:RuleGroup[]|[...RuleGroup[],SoftPreference|undefined]):Rule[];
 <T extends RuleGroup[]>(...rules:T extends []?never:T):Rule|Rule[];
 <T extends RuleGroup[]>(...args:T extends []?never:[...T,SoftPreference]):Rule|Rule[];
};
type Project<T,P extends string>=P extends keyof T?T[P]:P extends `${infer K}.${infer Rest}`?K extends keyof T?Project<T[K],Rest>:never:never;
type PropertyPath<T,D extends 0[]=[]>=string extends keyof T?string:D['length'] extends 8?never:{
 [K in keyof T & string]:K|(T[K] extends Expression?never:T[K] extends object?`${K}.${PropertyPath<T[K],[...D,0]>}`:never)
}[keyof T & string];
/** Project the same property from every item. @example select(items, 'size.width') */
export const select:<T,P extends PropertyPath<T>>(items:readonly T[],path:P)=>Project<T,P>[];
