/// <reference lib="esnext.disposable" />
import type {Change,ConflictExplanation,EditEffect,EditIntent,FailureCategory,FailureCode,MigratedSnapshot,NonlinearSolver,NumericValues,OKLCH,PaletteValues,Rect,Size,SnapshotFailure,SnapshotFailureReason,StoredRule,RuleGroup,NonlinearExpression,Layout,ScalarModel,Palette} from './index.mjs';

/** Any readable model snapshot: layout, scalars or palette. */
export type StateSnapshot=MigratedSnapshot['snapshot'];
/** Accepted values of a state: rectangles by object name, nested numbers, or OKLCH colors by name. */
export type StateValues=Record<string,Rect>|NumericValues|PaletteValues;
/** A state: plain JSON holding a snapshot and the rule-ID counter. Treat it as immutable; every update returns a new one. */
export interface State {readonly format:'constrain-state';readonly version:1;readonly sequence:number;readonly snapshot:StateSnapshot}
/** Construction options for a state, with the same fields as createLayout, createModel and createPalette. */
export type StateInit=
 |{kind:'layout';bounds:Size;objects:Record<string,Rect>;inset?:number;minSize?:number}
 |{kind:'scalars';values:NumericValues;bounds?:Record<string,{min?:number;max?:number}>}
 |{kind:'palette';colors:Record<string,OKLCH>;gamut?:'srgb'|'css'};
/** An affine expression as data: `constant` plus the sum of `terms` (variable path to coefficient). */
export interface PortableExpression {constant:number;terms:Record<string,number>}
/** An add-time check: the command is refused as `infeasible` when `low` is above `high` at the values current when the command applies. `{low}` and `{high}` in `message` stand for the two values. Checks run when a rule is added or replaced; they are never stored in the rule. */
export interface RuleCheck {low:PortableExpression;high:PortableExpression;message:string}
/** A rule as data: a stored rule without its ID. The core assigns the ID. `checks` are the add-time checks a recipe attaches (see `portableRules`). */
export type PortableRule=Omit<StoredRule,'id'>&{checks?:readonly RuleCheck[]};
/** Move a target: a path such as `photo.width` or a layout object / palette color name with a patch. `options` are layout edit intent. */
export interface EditCommand {type:'edit';target:string;value:number|Partial<Rect>|Partial<OKLCH>;options?:EditIntent}
/** Add rules atomically. `assign` gives them exactly these consecutive IDs (one per rule, above the highest ID ever issued): a recording uses it so a replay numbers rules as the live model did. */
export interface AddCommand {type:'add';rules:readonly PortableRule[];assign?:readonly string[]}
/** Replace the rules with these IDs by new ones, atomically. */
export interface ReplaceCommand {type:'replace';ids:readonly string[];rules:readonly PortableRule[];assign?:readonly string[]}
/** Remove rules by ID. */
export interface RemoveCommand {type:'remove';ids:readonly string[]}
/** Turn paused rules back on. */
export interface EnableCommand {type:'enable';ids:readonly string[]}
/** Pause rules without removing them. */
export interface DisableCommand {type:'disable';ids:readonly string[]}
/** Run commands in order as one atomic transaction. The first failure rejects the whole batch and its index is in `detail.index`. */
export interface BatchCommand {type:'batch';commands:readonly Command[];name?:string}
export type Command=EditCommand|AddCommand|ReplaceCommand|RemoveCommand|EnableCommand|DisableCommand|BatchCommand;
/** Settings for one call. `solver` supplies the nonlinear adapter a state needs; it is never stored in the state. `context` adds a change summary; `diagnose` explains an infeasible rejection. */
export interface ReduceOptions {solver?:NonlinearSolver;context?:boolean;diagnose?:boolean}
/** An accepted command. `state` is the next state, or the very same object when the outcome is `unchanged`. `ids` lists the IDs of rules the command created. */
export interface Updated {ok:true;outcome:'applied'|'adjusted'|'unchanged';values:StateValues;edits:EditEffect[];ids?:string[];change?:Change;state:State}
/** A refused command, or a state that cannot be read. `state` is the state you passed in, untouched. `values` repeats its accepted values when it could be read. */
export interface Refused {ok:false;outcome:'rejected';reason:FailureCode|SnapshotFailureReason;category:FailureCategory;message:string;detail?:Record<string,unknown>;values?:StateValues;draft?:unknown;conflict?:ConflictExplanation|null;state:State}
export type UpdateResult=Updated|Refused;
/** A new state, or the reason one could not be made. */
export type StateResult={ok:true;state:State}|{ok:false;outcome:'rejected';reason:FailureCode|SnapshotFailureReason;category:FailureCategory;message:string;detail?:Record<string,unknown>};
/** Portable rules, or the reason they could not be made. */
export type PortableRulesResult={ok:true;rules:PortableRule[]}|{ok:false;outcome:'rejected';reason:FailureCode|SnapshotFailureReason;category:FailureCategory;message:string;detail?:Record<string,unknown>};
/** The live model a rule builder receives: a scratch copy of the state that is discarded afterwards. */
export type ScratchModel=Layout|ScalarModel<NumericValues>|ScalarModel<NumericValues,NonlinearExpression>|Palette;

/** Build a state from a snapshot (any readable version) or from construction options. Bad data is reported, never thrown.
 * @example const {state}=createState({kind:'scalars',values:{width:100,height:50}});
 */
export const createState:{
 (init:StateInit,options?:{solver?:NonlinearSolver}):StateResult;
 (snapshot:StateSnapshot,options?:{solver?:NonlinearSolver}):StateResult;
 (input:unknown,options?:{solver?:NonlinearSolver}):StateResult;
};
/** Apply a command or an atomic batch to a state. Pure: nothing is mutated, no listener runs, nothing is kept between calls.
 * @example const next=reduce(state,{type:'edit',target:'width',value:120}).state;
 */
export const reduce:(state:State,command:Command,options?:ReduceOptions)=>UpdateResult;
/** Turn rules built from live references, recipes included, into portable rules for a command. Nothing is installed.
 * @example const {rules}=portableRules(state,m=>alignLeft([m.object('a'),m.object('b')]));
 */
export const portableRules:<M=ScratchModel>(state:State,build:(model:M)=>RuleGroup,options?:{solver?:NonlinearSolver})=>PortableRulesResult;
/** Read the accepted values of a state without restoring it. Returns detached copies.
 * @example readValues(state).width
 */
export const readValues:(state:State)=>StateValues;

/** The result of checking a command against a state without applying it. `needsSimulation` is true when the model can still refuse the command (a value that conflicts with a rule): `reduce` is that simulation. */
export type CommandCheck={ok:true;needsSimulation:boolean}|{ok:false;outcome:'rejected';reason:FailureCode|SnapshotFailureReason;category:FailureCategory;message:string;detail?:Record<string,unknown>};
/** Check a command against a state. It is `reduce` run as a simulation, so the two cannot disagree: whatever `reduce` rejects as invalid input, a missing target or rule or a bad version, this rejects with the same reason, category and detail.
 * A conflict with the state's rules is the model's own answer, not a fault of the command: it comes back `ok` with `needsSimulation: true`. The state is never changed.
 * @example const check=checkCommand(state,{type:'remove',ids:['r9']});
 */
export const checkCommand:(state:State,command:unknown,options?:{solver?:NonlinearSolver})=>CommandCheck;
