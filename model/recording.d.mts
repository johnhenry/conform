/// <reference lib="esnext.disposable" />
import type {FailureCategory,FailureCode,SnapshotDiff,SnapshotFailureReason,NonlinearSolver,Layout,ScalarModel,Palette,NumericValues,NonlinearExpression} from './index.mjs';
import type {Command,State,StateValues} from './core.mjs';

/** A model a recorder or a sync host can observe. */
export type Recordable=Layout|ScalarModel<NumericValues>|ScalarModel<NumericValues,NonlinearExpression>|Palette;
/** Why a log or a replay was refused: the shared failure reasons. */
export type RecordingFailureReason=FailureCode|SnapshotFailureReason;
/** A failed recording call. Same shape as every other failure; `detail.index` is the failing entry of a replay. */
export interface RecordingFailure {ok:false;outcome:'rejected';reason:RecordingFailureReason;category:FailureCategory;message:string;detail?:Record<string,unknown>}
/** How an accepted command ended. */
export type EntryOutcome='applied'|'adjusted'|'unchanged';
/** One accepted command, one transaction (a batch) or one committed gesture. `stepped: false` marks a command that made no history step. `gesture.expanded` means the entry holds every update of the gesture instead of the last one. */
export interface CommandEntry {kind:'command';command:Command;outcome?:EntryOutcome;stepped?:false;source?:string;at?:number;gesture?:{updates:number;expanded?:true}}
/** Undo or redo of whole steps. */
export interface TravelEntry {kind:'undo'|'redo';steps:number;source?:string;at?:number}
export type RecordingEntry=CommandEntry|TravelEntry;
/** A command the model refused, kept only when asked. `after` is how many entries preceded it. */
export interface RejectedAttempt {after:number;command:Command;reason:string;category:FailureCategory;message:string;source?:string;at?:number}
/** A named position in the log. */
export interface Checkpoint {label:string;index:number}
/** Where a log was cut: entries folded into the origin by the bound, and times the origin moved because something could not be expressed as a command. */
export interface Truncation {folded:number;rebased:number}
/** Why the origin moved. */
export interface RebaseNote {reason:string;dropped:number;lostCheckpoints:string[]}
/** What `onRebase` is told. `diverged: true` means folding could not replay the log and the log was kept (see `Recording.diverged`); otherwise the origin moved. */
export interface RebaseInfo {reason:string;dropped:number;lostCheckpoints:string[];diverged?:true;detail?:Record<string,unknown>}
/** Set when folding could not replay an entry the live model had accepted: the log is kept as evidence. `skipped` counts entries not stored after the log doubled its limit. */
export interface Divergence {reason:string;message:string;index:number;skipped:number;detail?:Record<string,unknown>}
/** A portable log: plain JSON. `origin` is a complete state, so the entries replay from it without anything that came before. */
export interface Recording {format:'constrain-recording';version:1;history?:{limit:number};origin:State;entries:RecordingEntry[];attempts?:RejectedAttempt[];checkpoints?:Checkpoint[];truncation:Truncation;notes?:RebaseNote[];diverged?:Divergence;redacted?:true}
export interface RecordOptions {
 /** Most entries kept; older ones fold into the origin. 1 to 100000, default 1000. */
 limit?:number;
 /** Keep rejected attempts: `true` keeps 100, `{ limit }` up to 1000. */
 attempts?:boolean|{limit:number};
 /** Label stored on every entry until changed with `recorder.source`. */
 source?:string;
 /** Store `at` (from `now`) on every entry. Off by default. */
 timestamps?:boolean;
 now?:()=>number;
 /** The nonlinear adapter the model was made with, when it has one. */
 solver?:NonlinearSolver;
 /** `final` records a gesture as its last update when that reproduces the result, otherwise all updates; `updates` always records them all. */
 gestures?:'final'|'updates';
 /** Called whenever the origin moves (or folding fails): the reason, how many entries were dropped and the checkpoints that could not be kept. A rebase is never silent. */
 onRebase?:(info:RebaseInfo)=>void;
 /** Where folding runs: called with a task that does a bounded slice of the work and asks for the next. Default `queueMicrotask`. */
 schedule?:(task:()=>void)=>void;
}
export interface RecorderStats {entries:number;attempts:number;folded:number;rebased:number;undoable:number;redoable:number;diverged:boolean;waiting:boolean}
/** Handle returned by recordEdits. */
export interface Recorder {
 export():Recording;
 pause():void;resume():void;stop():void;clear():void;
 checkpoint(label:string):void;
 source:string|undefined;
 readonly active:boolean;readonly paused:boolean;/** True while a gesture that was open at the start has not ended: nothing is recorded until it does. */readonly waiting:boolean;readonly size:number;readonly stats:RecorderStats;
 [Symbol.dispose]():void;
}
/** Record the committed edits of a live model as a portable log that replays on the pure core. Opt-in: nothing is kept until you call it.
 * @example const recorder=recordEdits(layout);layout.edit('photo',{x:40});const log=recorder.export();
 */
export const recordEdits:(model:Recordable,options?:RecordOptions)=>Recorder;

export interface ReplayOptions {to?:number|string;solver?:NonlinearSolver;diffs?:boolean;attempts?:boolean}
/** What one replayed entry did. `diff` is the snapshot diff of the entry when `diffs` was asked for. */
export interface ReplayStep {index:number;kind:'command'|'undo'|'redo';outcome:EntryOutcome|'applied';stepped:boolean;diff?:SnapshotDiff|null}
/** An attempt that no longer refuses for the recorded reason. */
export interface AttemptFinding {after:number;reason:string;now:string}
export interface Replayed {ok:true;state:State;values:StateValues;applied:number;entries:ReplayStep[];history:{undo:number;redo:number};findings?:AttemptFinding[]}
/** A replay that stopped: `detail.index` is the failing entry, `state` and `values` are those of the last entry that applied. */
export interface ReplayFailure extends RecordingFailure {state?:State;values?:StateValues;applied?:number;steps?:ReplayStep[]}
/** Replay a recording on the pure core. Nothing live is touched. `to` stops after that many entries or at a checkpoint label.
 * @example const played=replay(log,{diffs:true});if(!played.ok)console.log(played.detail.index);
 */
export const replay:(recording:unknown,options?:ReplayOptions)=>Replayed|ReplayFailure;
/** Validate a recording read from untrusted data without replaying it. */
export const checkRecording:(input:unknown,options?:{solver?:NonlinearSolver})=>{ok:true;recording:Recording;state:State;version:number;entries:number;attempts:number}|RecordingFailure;

/** A shareable fixture: a recording, the final snapshot it must reach and the diff each entry must make. */
export interface BugReport {format:'constrain-bug-report';version:1;title?:string;notes?:string;warnings:string[];recording:Recording;expected:{snapshot:State['snapshot'];sequence:number;steps:Array<{index:number;outcome:string;stepped:boolean;diff:SnapshotDiff|null}>}}
export const createBugReport:(recording:unknown,options?:{title?:string;notes?:string;solver?:NonlinearSolver})=>{ok:true;report:BugReport}|RecordingFailure|ReplayFailure;
/** One thing a verified report did differently from what it expects. */
export type ReportDifference=
 |{kind:'final';diff:SnapshotDiff}
 |{kind:'length';expected:number;actual:number}
 |{kind:'outcome';index:number;expected:string;actual:string}
 |{kind:'diff';index:number;expected:unknown;actual:unknown}
 |{kind:'sequence';expected:number;actual:number};
/** `ok` says the check could run, `matches` says nothing differed. */
export const verifyBugReport:(report:unknown,options?:{solver?:NonlinearSolver;tolerance?:number})=>{ok:true;matches:boolean;differences:ReportDifference[];replay:Replayed}|RecordingFailure|ReplayFailure;
/** A copy of a recording without free text: rule names (a `preset:<id>:<instance>` name stays), transaction names, sources, checkpoint labels and attempt messages. Numbers and object names stay. */
export const redactRecording:(recording:unknown,options?:{solver?:NonlinearSolver})=>{ok:true;recording:Recording}|RecordingFailure;
